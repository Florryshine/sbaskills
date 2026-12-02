-- Music Studio 2 Phase 2: route neural generation and CPU rendering through
-- separate pools while preserving the existing durable job queue.
alter table public.music_render_jobs
  add column if not exists worker_pool text not null default 'cpu_render',
  add column if not exists generation_mode text not null default 'procedural',
  add column if not exists generated_audio_url text,
  add column if not exists generated_audio_storage_path text,
  add column if not exists generated_audio_duration_seconds numeric(10,2),
  add column if not exists generation_metadata jsonb not null default '{}'::jsonb;

alter table public.music_render_jobs
  drop constraint if exists music_render_jobs_worker_pool_check,
  add constraint music_render_jobs_worker_pool_check
    check (worker_pool in ('cpu_render','gpu_music'));

alter table public.music_render_jobs
  drop constraint if exists music_render_jobs_generation_mode_check,
  add constraint music_render_jobs_generation_mode_check
    check (generation_mode in ('procedural','ace_step'));

create index if not exists idx_music_render_jobs_pool_queue
  on public.music_render_jobs(worker_pool,created_at)
  where status in ('queued','processing');

-- Replace the old one-argument function with a backward-compatible two-argument
-- function. Existing CPU worker calls that only pass p_worker_id use the default.
drop function if exists public.claim_music_render_job(text);
create or replace function public.claim_music_render_job(
  p_worker_id text,
  p_worker_pool text default 'cpu_render'
)
returns setof public.music_render_jobs
language plpgsql security definer set search_path=public as $$
begin
  if p_worker_pool not in ('cpu_render','gpu_music') then
    raise exception 'Unsupported music worker pool: %', p_worker_pool;
  end if;

  update public.music_render_jobs
  set status='failed',stage='failed',
      stage_message='Worker stopped responding repeatedly',
      error_message='Background worker stopped responding after '||attempt_count||' attempts.',
      claim_token=null,worker_id=null,claimed_at=null,heartbeat_at=null,updated_at=now()
  where worker_pool=p_worker_pool
    and status='processing'
    and (heartbeat_at is null or heartbeat_at < now()-interval '5 minutes')
    and attempt_count>=max_attempts;

  return query
  with candidate as (
    select id
    from public.music_render_jobs
    where worker_pool=p_worker_pool
      and (
        (status='queued' and attempt_count<max_attempts)
        or (status='processing'
            and (heartbeat_at is null or heartbeat_at<now()-interval '5 minutes')
            and attempt_count<max_attempts)
      )
    order by created_at
    for update skip locked
    limit 1
  )
  update public.music_render_jobs j
  set status='processing',
      stage=case when j.stage in ('queued','failed') then 'preparing' else j.stage end,
      stage_message=case when p_worker_pool='gpu_music'
        then 'GPU music worker claimed this song'
        else 'CPU renderer claimed this song' end,
      claim_token=gen_random_uuid(),
      worker_id=left(coalesce(p_worker_id,'music-worker'),120),
      claimed_at=now(),heartbeat_at=now(),
      attempt_count=j.attempt_count+1,updated_at=now()
  from candidate c
  where j.id=c.id
  returning j.*;
end;
$$;
revoke all on function public.claim_music_render_job(text,text) from public,anon,authenticated;
grant execute on function public.claim_music_render_job(text,text) to service_role;

-- GPU jobs are polled by the dedicated GPU worker, never dispatched to the
-- GitHub Actions CPU renderer. A successful GPU job moves itself to cpu_render.
create or replace function public.music_render_jobs_dispatch_trigger()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op='INSERT' then
    if new.status='queued' and new.worker_pool='cpu_render' then
      perform public.music_render_dispatch_renderer('job-created');
    end if;
  elsif new.status='queued' and old.status is distinct from new.status
        and new.worker_pool='cpu_render' then
    perform public.music_render_dispatch_renderer('job-requeued');
  end if;
  return new;
end;
$$;

create or replace function public.music_render_sweep_renderer()
returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_waiting boolean; v_worker_online boolean; v_recent_dispatch boolean;
begin
  perform public.music_render_reconcile_dispatches();
  select exists(
    select 1 from public.music_render_jobs
    where worker_pool='cpu_render'
      and status in ('queued','processing')
      and (status='queued' or heartbeat_at is null or heartbeat_at<now()-interval '5 minutes')
  ) into v_waiting;
  if not v_waiting then return false; end if;

  select exists(
    select 1 from public.music_render_workers
    where last_seen_at>now()-interval '90 seconds'
      and coalesce(info->>'pool','cpu_render')='cpu_render'
  ) into v_worker_online;
  if v_worker_online then return false; end if;

  select exists(
    select 1 from public.music_render_dispatch_attempts
    where created_at>now()-interval '3 minutes'
  ) into v_recent_dispatch;
  if v_recent_dispatch then return false; end if;

  perform public.music_render_dispatch_renderer('minute-sweeper');
  return true;
end;
$$;
