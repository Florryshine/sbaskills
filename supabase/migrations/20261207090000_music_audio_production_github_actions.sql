-- GitHub Actions dispatch for Music Studio CPU audio-production jobs.
-- Audio production is a separate queue pool and must never be claimed by the
-- browser/Remotion music renderer (cpu_render).
create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.music_audio_dispatch_attempts (
  id bigint generated always as identity primary key,
  request_id bigint,
  source text not null default 'unknown',
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  http_status integer,
  error_message text
);
alter table public.music_audio_dispatch_attempts enable row level security;
revoke all on public.music_audio_dispatch_attempts from public, anon, authenticated;
grant all on public.music_audio_dispatch_attempts to service_role;

create or replace function public.music_audio_production_dispatch(p_source text default 'job-created')
returns bigint
language plpgsql
security definer
set search_path = public, vault, net, pg_temp
as $$
declare
  v_token text;
  v_request_id bigint;
begin
  select decrypted_secret into v_token
  from vault.decrypted_secrets
  where name = 'github_dispatch_token'
  limit 1;

  if coalesce(v_token, '') = '' then
    insert into public.music_audio_dispatch_attempts(source, error_message)
    values (coalesce(p_source, 'unknown'), 'missing_token: github_dispatch_token is not configured in Supabase Vault');
    return null;
  end if;

  v_request_id := net.http_post(
    url := 'https://api.github.com/repos/Florryshine/sbaskills/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_token,
      'Accept', 'application/vnd.github+json',
      'Content-Type', 'application/json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'SBA-Music-Audio-Production'
    ),
    body := jsonb_build_object(
      'event_type', 'music-audio-production-job',
      'client_payload', jsonb_build_object('source', coalesce(p_source, 'unknown'))
    ),
    timeout_milliseconds := 5000
  );

  insert into public.music_audio_dispatch_attempts(source, request_id)
  values (coalesce(p_source, 'unknown'), v_request_id);
  return v_request_id;
exception when others then
  insert into public.music_audio_dispatch_attempts(source, error_message)
  values (coalesce(p_source, 'unknown'), left(sqlerrm, 1000));
  return null;
end;
$$;

revoke all on function public.music_audio_production_dispatch(text) from public, anon, authenticated;
grant execute on function public.music_audio_production_dispatch(text) to service_role;

create or replace function public.music_audio_production_dispatch_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'queued'
     and new.worker_pool = 'cpu_audio'
     and new.generation_mode = 'audio_production'
     and (
       tg_op = 'INSERT'
       or old.status is distinct from new.status
       or old.worker_pool is distinct from new.worker_pool
       or old.generation_mode is distinct from new.generation_mode
     ) then
    perform public.music_audio_production_dispatch('job-queued');
  end if;
  return new;
end;
$$;

revoke all on function public.music_audio_production_dispatch_trigger() from public, anon, authenticated;
drop trigger if exists music_audio_production_auto_dispatch on public.music_render_jobs;
create trigger music_audio_production_auto_dispatch
after insert or update of status, worker_pool, generation_mode on public.music_render_jobs
for each row execute function public.music_audio_production_dispatch_trigger();

create or replace function public.music_audio_production_sweep()
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_waiting boolean;
  v_worker_online boolean;
  v_recent_dispatch boolean;
begin
  update public.music_audio_dispatch_attempts a
  set http_status = r.status_code,
      error_message = coalesce(r.error_msg,
        case when r.status_code < 200 or r.status_code >= 300 then left(r.content, 1000) else null end),
      completed_at = now()
  from net._http_response r
  where a.request_id = r.id and a.completed_at is null;

  select exists (
    select 1 from public.music_render_jobs
    where worker_pool = 'cpu_audio'
      and generation_mode = 'audio_production'
      and (
        status = 'queued'
        or (status = 'processing' and (heartbeat_at is null or heartbeat_at < now() - interval '5 minutes'))
      )
      and attempt_count < max_attempts
  ) into v_waiting;
  if not v_waiting then return false; end if;

  select exists (
    select 1 from public.music_render_workers
    where last_seen_at > now() - interval '90 seconds'
      and info->>'pool' = 'cpu_audio'
  ) into v_worker_online;
  if v_worker_online then return false; end if;

  select exists (
    select 1 from public.music_audio_dispatch_attempts
    where created_at > now() - interval '3 minutes'
  ) into v_recent_dispatch;
  if v_recent_dispatch then return false; end if;

  perform public.music_audio_production_dispatch('minute-sweeper');
  return true;
end;
$$;

revoke all on function public.music_audio_production_sweep() from public, anon, authenticated;
grant execute on function public.music_audio_production_sweep() to service_role;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in select jobid from cron.job where jobname = 'music-audio-production-sweeper' loop
    perform cron.unschedule(v_job_id);
  end loop;
  perform cron.schedule(
    'music-audio-production-sweeper',
    '* * * * *',
    'select public.music_audio_production_sweep();'
  );
end;
$$;

-- Dispatch any audio-production jobs that were queued before this migration.
select public.music_audio_production_dispatch('migration-backfill')
where exists (
  select 1 from public.music_render_jobs
  where worker_pool = 'cpu_audio'
    and generation_mode = 'audio_production'
    and status = 'queued'
);
