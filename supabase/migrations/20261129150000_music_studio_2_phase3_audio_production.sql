-- Music Studio 2 Phase 3: audio production jobs share the existing durable queue.
alter table public.music_render_jobs
  drop constraint if exists music_render_jobs_worker_pool_check,
  add constraint music_render_jobs_worker_pool_check
    check (worker_pool in ('cpu_render','gpu_music','cpu_audio'));

alter table public.music_render_jobs
  drop constraint if exists music_render_jobs_generation_mode_check,
  add constraint music_render_jobs_generation_mode_check
    check (generation_mode in ('procedural','ace_step','audio_production'));

alter table public.music_render_jobs
  add column if not exists audio_stems jsonb not null default '[]'::jsonb,
  add column if not exists audio_exports jsonb not null default '{}'::jsonb,
  add column if not exists audio_mastering_metadata jsonb not null default '{}'::jsonb;

-- Keep the existing claim contract and lease semantics; only add the audio pool.
drop function if exists public.claim_music_render_job(text,text);
create or replace function public.claim_music_render_job(
  p_worker_id text,
  p_worker_pool text default 'cpu_render'
)
returns setof public.music_render_jobs
language plpgsql security definer set search_path=public as $$
begin
  if p_worker_pool not in ('cpu_render','gpu_music','cpu_audio') then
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
    select id from public.music_render_jobs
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
      stage_message=case
        when p_worker_pool='gpu_music' then 'GPU music worker claimed this song'
        when p_worker_pool='cpu_audio' then 'CPU audio production worker claimed this mix'
        else 'CPU renderer claimed this song' end,
      claim_token=gen_random_uuid(),
      worker_id=left(coalesce(p_worker_id,'music-worker'),120),
      claimed_at=now(),heartbeat_at=now(),
      attempt_count=j.attempt_count+1,updated_at=now()
  from candidate c where j.id=c.id
  returning j.*;
end;
$$;
revoke all on function public.claim_music_render_job(text,text) from public,anon,authenticated;
grant execute on function public.claim_music_render_job(text,text) to service_role;
