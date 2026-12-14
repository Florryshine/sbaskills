-- Dispatch Zach 3D and Stick Figure 2D jobs as soon as they enter the shared upstream queue.
-- Previously these workers depended only on a 10-minute GitHub schedule and had no
-- repository_dispatch subscription, so jobs could remain queued without a worker run.

create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.upstream_template_dispatch_attempts (
  id bigint generated always as identity primary key,
  template_id text not null,
  event_type text not null,
  source text not null default 'unknown',
  request_id bigint,
  http_status integer,
  error_message text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

alter table public.upstream_template_dispatch_attempts enable row level security;
revoke all on public.upstream_template_dispatch_attempts from public, anon, authenticated;
grant all on public.upstream_template_dispatch_attempts to service_role;

create or replace function public.dispatch_upstream_template_worker(
  p_template_id text,
  p_source text default 'job-queued'
)
returns bigint
language plpgsql
security definer
set search_path = public, vault, net, pg_temp
as $$
declare
  v_token text;
  v_event_type text;
  v_request_id bigint;
begin
  v_event_type := case p_template_id
    when 'zach-d-films' then 'zach-3d-job'
    when 'stick-figure' then 'stick-figure-job'
    else null
  end;

  if v_event_type is null then
    raise exception 'Unsupported upstream template worker: %', p_template_id;
  end if;

  select decrypted_secret into v_token
  from vault.decrypted_secrets
  where name = 'github_dispatch_token'
  limit 1;

  if coalesce(v_token, '') = '' then
    insert into public.upstream_template_dispatch_attempts(template_id,event_type,source,error_message)
    values (p_template_id,v_event_type,coalesce(p_source,'unknown'),'missing_token: github_dispatch_token is not configured in Supabase Vault');
    return null;
  end if;

  v_request_id := net.http_post(
    url := 'https://api.github.com/repos/Florryshine/sbaskills/dispatches',
    headers := jsonb_build_object(
      'Authorization','Bearer ' || v_token,
      'Accept','application/vnd.github+json',
      'Content-Type','application/json',
      'X-GitHub-Api-Version','2022-11-28',
      'User-Agent','SBA-Upstream-Template-Dispatcher'
    ),
    body := jsonb_build_object(
      'event_type',v_event_type,
      'client_payload',jsonb_build_object('template_id',p_template_id,'source',coalesce(p_source,'unknown'))
    ),
    timeout_milliseconds := 5000
  );

  insert into public.upstream_template_dispatch_attempts(template_id,event_type,source,request_id)
  values (p_template_id,v_event_type,coalesce(p_source,'unknown'),v_request_id);
  return v_request_id;
exception when others then
  insert into public.upstream_template_dispatch_attempts(template_id,event_type,source,error_message)
  values (
    p_template_id,
    coalesce(v_event_type,'unknown'),
    coalesce(p_source,'unknown'),
    left(sqlerrm,1000)
  );
  return null;
end;
$$;

revoke all on function public.dispatch_upstream_template_worker(text,text) from public, anon, authenticated;
grant execute on function public.dispatch_upstream_template_worker(text,text) to service_role;

create or replace function public.upstream_template_jobs_dispatch_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'queued'
     and new.template_id in ('zach-d-films','stick-figure')
     and (
       tg_op = 'INSERT'
       or old.status is distinct from new.status
       or old.template_id is distinct from new.template_id
     ) then
    perform public.dispatch_upstream_template_worker(new.template_id,'job-queued');
  end if;
  return new;
end;
$$;

revoke all on function public.upstream_template_jobs_dispatch_trigger() from public, anon, authenticated;
drop trigger if exists upstream_template_jobs_auto_dispatch on public.upstream_template_jobs;
create trigger upstream_template_jobs_auto_dispatch
after insert or update of status, template_id on public.upstream_template_jobs
for each row execute function public.upstream_template_jobs_dispatch_trigger();

create or replace function public.upstream_template_jobs_dispatch_sweep()
returns integer
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
declare
  v_template_id text;
  v_count integer := 0;
begin
  update public.upstream_template_dispatch_attempts a
  set http_status = r.status_code,
      error_message = coalesce(r.error_msg,
        case when r.status_code < 200 or r.status_code >= 300 then left(r.content,1000) else null end),
      completed_at = now()
  from net._http_response r
  where a.request_id = r.id and a.completed_at is null;

  for v_template_id in
    select distinct j.template_id
    from public.upstream_template_jobs j
    where j.template_id in ('zach-d-films','stick-figure')
      and j.cancel_requested = false
      and j.attempt_count < j.max_attempts
      and (
        j.status = 'queued'
        or (j.status = 'processing' and (j.heartbeat_at is null or j.heartbeat_at < now() - interval '5 minutes'))
      )
      and not exists (
        select 1
        from public.upstream_template_dispatch_attempts a
        where a.template_id = j.template_id
          and a.created_at > now() - interval '90 seconds'
          and (a.completed_at is null or a.http_status between 200 and 299)
      )
  loop
    perform public.dispatch_upstream_template_worker(v_template_id,'minute-sweeper');
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.upstream_template_jobs_dispatch_sweep() from public, anon, authenticated;
grant execute on function public.upstream_template_jobs_dispatch_sweep() to service_role;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in select jobid from cron.job where jobname = 'upstream-template-worker-dispatch-sweeper' loop
    perform cron.unschedule(v_job_id);
  end loop;
  perform cron.schedule(
    'upstream-template-worker-dispatch-sweeper',
    '* * * * *',
    'select public.upstream_template_jobs_dispatch_sweep();'
  );
end;
$$;

-- Dispatch any eligible jobs that were already waiting before this migration.
select public.dispatch_upstream_template_worker(template_id,'migration-backfill')
from (
  select distinct template_id
  from public.upstream_template_jobs
  where template_id in ('zach-d-films','stick-figure')
    and status = 'queued'
    and cancel_requested = false
    and attempt_count < max_attempts
) queued;
