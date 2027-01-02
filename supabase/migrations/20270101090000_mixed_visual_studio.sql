-- Mixed Visual Studio — real multi-engine production queue.
--
-- Topic (or supplied script) -> auto-planned segments across engines ->
-- per-segment narration -> per-engine adapter renders -> concatenation,
-- music mix, output validation -> R2 upload + content library registration.
-- Same durable-job contract as the motion graphics engine.

create table if not exists public.mixed_visual_projects (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  topic text not null,
  source text not null default 'topic' check (source in ('topic', 'script')),
  script_text text,
  target_duration_seconds integer check (target_duration_seconds is null or (target_duration_seconds between 20 and 600)),
  orientation text not null default '9:16' check (orientation in ('9:16', '16:9', '1:1')),
  voice_id text not null default 'host_a',
  brand_line text not null default 'Shiney Brain Academy',
  plan jsonb,
  segments jsonb,
  narration jsonb,
  audio_meta jsonb,
  status text not null default 'queued'
    check (status in ('draft', 'queued', 'planning', 'plan_ready', 'rendering', 'ready', 'failed')),
  stage text not null default 'queued',
  stage_message text,
  progress integer not null default 0 check (progress between 0 and 100),
  current_segment integer,
  total_segments integer,
  error_message text,
  video_url text,
  video_storage_path text,
  storage_provider text,
  video_size_bytes bigint,
  duration_seconds numeric,
  content_asset_id uuid,
  media_file_id uuid,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_mixed_visual_projects_status
  on public.mixed_visual_projects(status, updated_at desc);

create table if not exists public.mixed_visual_jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.mixed_visual_projects(id) on delete cascade,
  job_type text not null check (job_type in ('plan', 'render')),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'completed', 'failed', 'cancelled')),
  stage text,
  stage_message text,
  progress integer not null default 0 check (progress between 0 and 100),
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  error_message text,
  claim_token uuid,
  worker_id text,
  claimed_at timestamptz,
  heartbeat_at timestamptz,
  attempt_count integer not null default 0,
  max_attempts integer not null default 3,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_mixed_visual_jobs_queue
  on public.mixed_visual_jobs(status, created_at)
  where status in ('queued', 'processing');
create index if not exists idx_mixed_visual_jobs_project
  on public.mixed_visual_jobs(project_id, created_at desc);

create table if not exists public.mixed_visual_workers (
  worker_id text primary key,
  last_seen_at timestamptz not null default now(),
  current_job_id uuid,
  info jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_mixed_visual_workers_seen
  on public.mixed_visual_workers(last_seen_at desc);

drop trigger if exists trg_mixed_visual_projects_updated on public.mixed_visual_projects;
create trigger trg_mixed_visual_projects_updated before update on public.mixed_visual_projects
  for each row execute function public.set_updated_at();
drop trigger if exists trg_mixed_visual_jobs_updated on public.mixed_visual_jobs;
create trigger trg_mixed_visual_jobs_updated before update on public.mixed_visual_jobs
  for each row execute function public.set_updated_at();

alter table public.mixed_visual_projects enable row level security;
alter table public.mixed_visual_jobs enable row level security;
alter table public.mixed_visual_workers enable row level security;

drop policy if exists "Admins manage mixed visual projects" on public.mixed_visual_projects;
create policy "Admins manage mixed visual projects" on public.mixed_visual_projects
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));

drop policy if exists "Admins read mixed visual jobs" on public.mixed_visual_jobs;
create policy "Admins read mixed visual jobs" on public.mixed_visual_jobs
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));
drop policy if exists "Admins create mixed visual jobs" on public.mixed_visual_jobs;
create policy "Admins create mixed visual jobs" on public.mixed_visual_jobs
  for insert to authenticated
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));
drop policy if exists "Admins update mixed visual jobs" on public.mixed_visual_jobs;
create policy "Admins update mixed visual jobs" on public.mixed_visual_jobs
  for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));

revoke all on public.mixed_visual_workers from public, anon, authenticated;
grant all on public.mixed_visual_workers to service_role;
grant all on public.mixed_visual_projects, public.mixed_visual_jobs to service_role;

create or replace function public.claim_mixed_visual_job(p_worker_id text)
returns public.mixed_visual_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed public.mixed_visual_jobs;
begin
  update public.mixed_visual_jobs
     set status = 'failed', stage = 'failed',
         stage_message = 'Worker lease expired after the maximum retry count.',
         error_message = coalesce(error_message, 'Worker lease expired.'),
         claim_token = null, worker_id = null, claimed_at = null, heartbeat_at = null,
         updated_at = now(), completed_at = now()
   where status = 'processing'
     and attempt_count >= max_attempts
     and (heartbeat_at is null or heartbeat_at < now() - interval '5 minutes');

  with candidate as (
    select id
      from public.mixed_visual_jobs
     where status = 'queued'
        or (status = 'processing' and heartbeat_at < now() - interval '5 minutes')
     order by created_at asc
     for update skip locked
     limit 1
  )
  update public.mixed_visual_jobs j
     set status = 'processing', stage = 'claimed',
         stage_message = 'Claimed by worker ' || p_worker_id,
         claim_token = gen_random_uuid(), worker_id = p_worker_id,
         claimed_at = now(), heartbeat_at = now(),
         attempt_count = j.attempt_count + 1, updated_at = now()
    from candidate
   where j.id = candidate.id
  returning j.* into claimed;

  return claimed;
end;
$$;

revoke all on function public.claim_mixed_visual_job(text) from public, anon, authenticated;
grant execute on function public.claim_mixed_visual_job(text) to service_role;

create or replace function public.mixed_visual_job_heartbeat(
  p_job_id uuid, p_claim_token uuid, p_stage text default null,
  p_progress integer default null, p_message text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.mixed_visual_jobs
     set heartbeat_at = now(),
         stage = coalesce(p_stage, stage),
         progress = coalesce(least(greatest(p_progress, 0), 100), progress),
         stage_message = coalesce(p_message, stage_message),
         updated_at = now()
   where id = p_job_id and claim_token = p_claim_token and status = 'processing';
  return found;
end;
$$;

revoke all on function public.mixed_visual_job_heartbeat(uuid, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.mixed_visual_job_heartbeat(uuid, uuid, text, integer, text) to service_role;

-- GitHub Actions renderer dispatch (requires github_dispatch_token in Vault).
create table if not exists public.mixed_visual_dispatch_attempts (
  id bigint generated always as identity primary key,
  request_id bigint,
  source text not null default 'unknown',
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  http_status integer,
  error_message text
);

alter table public.mixed_visual_dispatch_attempts enable row level security;
revoke all on public.mixed_visual_dispatch_attempts from public, anon, authenticated;
grant all on public.mixed_visual_dispatch_attempts to service_role;

create or replace function public.mixed_visual_dispatch_renderer(p_source text default 'job-created')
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
  from vault.decrypted_secrets where name = 'github_dispatch_token' limit 1;
  if coalesce(v_token, '') = '' then
    insert into public.mixed_visual_dispatch_attempts(source, error_message)
    values (coalesce(p_source, 'unknown'), 'missing_token: add github_dispatch_token to Supabase Vault');
    return null;
  end if;
  v_request_id := net.http_post(
    url := 'https://api.github.com/repos/Florryshine/sbaskills/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_token,
      'Accept', 'application/vnd.github+json',
      'Content-Type', 'application/json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'SBA-MixedVisual-Dispatcher'
    ),
    body := jsonb_build_object('event_type', 'mixed-visual-render', 'client_payload', jsonb_build_object('source', coalesce(p_source, 'unknown'))),
    timeout_milliseconds := 5000
  );
  insert into public.mixed_visual_dispatch_attempts(source, request_id)
  values (coalesce(p_source, 'unknown'), v_request_id);
  return v_request_id;
exception when others then
  insert into public.mixed_visual_dispatch_attempts(source, error_message)
  values (coalesce(p_source, 'unknown'), left(sqlerrm, 1000));
  return null;
end;
$$;

revoke all on function public.mixed_visual_dispatch_renderer(text) from public, anon, authenticated;
grant execute on function public.mixed_visual_dispatch_renderer(text) to service_role;

create or replace function public.mixed_visual_jobs_dispatch_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    perform public.mixed_visual_dispatch_renderer('job-created');
  elsif new.status = 'queued' and old.status is distinct from new.status then
    perform public.mixed_visual_dispatch_renderer('job-requeued');
  end if;
  return new;
end;
$$;

drop trigger if exists mixed_visual_jobs_auto_dispatch on public.mixed_visual_jobs;
create trigger mixed_visual_jobs_auto_dispatch
after insert or update of status on public.mixed_visual_jobs
for each row execute function public.mixed_visual_jobs_dispatch_trigger();

create or replace function public.mixed_visual_dispatch_sweeper()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.mixed_visual_jobs
     where status = 'queued' or (status = 'processing' and heartbeat_at < now() - interval '5 minutes')
  ) and not exists (
    select 1 from public.mixed_visual_jobs
     where status = 'processing' and heartbeat_at > now() - interval '90 seconds'
  ) and not exists (
    select 1 from public.mixed_visual_dispatch_attempts
     where created_at > now() - interval '90 seconds' and http_status = 204
  ) then
    perform public.mixed_visual_dispatch_renderer('sweeper');
  end if;
end;
$$;

revoke all on function public.mixed_visual_jobs_dispatch_trigger() from public, anon, authenticated;
revoke all on function public.mixed_visual_dispatch_sweeper() from public, anon, authenticated;

select cron.schedule(
  'mixed-visual-renderer-sweeper',
  '* * * * *',
  $$select public.mixed_visual_dispatch_sweeper();$$
);
