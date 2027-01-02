-- Text Animation Video Engine — production queue.
--
-- Topic/message/script -> planned kinetic-typography storyboard -> narration ->
-- Remotion render -> validated MP4 -> R2 + content library registration.
-- Same durable-job contract as the motion graphics engine (claim RPC with
-- stale-lease takeover, heartbeat, attempt budget, GitHub Actions dispatch).

create table if not exists public.text_animation_projects (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  topic text,
  source text not null default 'topic' check (source in ('topic', 'message', 'script')),
  script_text text,
  input_mode text not null default 'topic' check (input_mode in ('topic', 'message', 'script')),
  input_text text,
  target_duration_seconds integer check (target_duration_seconds is null or (target_duration_seconds between 15 and 600)),
  preset text not null default 'impact' check (preset in ('impact', 'editorial', 'neon', 'minimal', 'cinematic')),
  animation text not null default 'auto',
  orientation text not null default '9:16' check (orientation in ('9:16', '16:9', '1:1')),
  fps integer not null default 30,
  voice_id text not null default 'host_a',
  brand_line text not null default 'Shiney Brain Academy',
  subtitles boolean not null default true,
  plan jsonb,
  scenes jsonb,
  narration jsonb,
  audio_meta jsonb,
  status text not null default 'queued'
    check (status in ('draft', 'queued', 'planning', 'plan_ready', 'rendering', 'ready', 'failed')),
  stage text not null default 'queued',
  stage_message text,
  progress integer not null default 0 check (progress between 0 and 100),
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

create index if not exists idx_text_animation_projects_status
  on public.text_animation_projects(status, updated_at desc);

create table if not exists public.text_animation_jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.text_animation_projects(id) on delete cascade,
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

create index if not exists idx_text_animation_jobs_queue
  on public.text_animation_jobs(status, created_at)
  where status in ('queued', 'processing');
create index if not exists idx_text_animation_jobs_project
  on public.text_animation_jobs(project_id, created_at desc);

create table if not exists public.text_animation_workers (
  worker_id text primary key,
  last_seen_at timestamptz not null default now(),
  current_job_id uuid,
  info jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_text_animation_workers_seen
  on public.text_animation_workers(last_seen_at desc);

-- Updated-at bookkeeping.
drop trigger if exists trg_text_animation_projects_updated on public.text_animation_projects;
create trigger trg_text_animation_projects_updated before update on public.text_animation_projects
  for each row execute function public.set_updated_at();
drop trigger if exists trg_text_animation_jobs_updated on public.text_animation_jobs;
create trigger trg_text_animation_jobs_updated before update on public.text_animation_jobs
  for each row execute function public.set_updated_at();

-- RLS: admins manage the studio through authenticated API routes; the worker
-- uses the service role.
alter table public.text_animation_projects enable row level security;
alter table public.text_animation_jobs enable row level security;
alter table public.text_animation_workers enable row level security;

drop policy if exists "Admins manage text animation projects" on public.text_animation_projects;
create policy "Admins manage text animation projects" on public.text_animation_projects
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));

drop policy if exists "Admins read text animation jobs" on public.text_animation_jobs;
create policy "Admins read text animation jobs" on public.text_animation_jobs
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));
drop policy if exists "Admins create text animation jobs" on public.text_animation_jobs;
create policy "Admins create text animation jobs" on public.text_animation_jobs
  for insert to authenticated
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));
drop policy if exists "Admins update text animation jobs" on public.text_animation_jobs;
create policy "Admins update text animation jobs" on public.text_animation_jobs
  for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));

revoke all on public.text_animation_workers from public, anon, authenticated;
grant all on public.text_animation_workers to service_role;
grant all on public.text_animation_projects, public.text_animation_jobs to service_role;

-- Atomic claim with stale-lease takeover and poison-pill protection.
create or replace function public.claim_text_animation_job(p_worker_id text)
returns public.text_animation_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed public.text_animation_jobs;
begin
  -- A worker died without heartbeating: fail the job once attempts ran out.
  update public.text_animation_jobs
     set status = 'failed',
         stage = 'failed',
         stage_message = 'Worker lease expired after the maximum retry count.',
         error_message = coalesce(error_message, 'Worker lease expired.'),
         claim_token = null, worker_id = null, claimed_at = null, heartbeat_at = null,
         updated_at = now(), completed_at = now()
   where status = 'processing'
     and attempt_count >= max_attempts
     and (heartbeat_at is null or heartbeat_at < now() - interval '5 minutes');

  with candidate as (
    select id
      from public.text_animation_jobs
     where status = 'queued'
        or (status = 'processing' and heartbeat_at < now() - interval '5 minutes')
     order by created_at asc
     for update skip locked
     limit 1
  )
  update public.text_animation_jobs j
     set status = 'processing',
         stage = 'claimed',
         stage_message = 'Claimed by worker ' || p_worker_id,
         claim_token = gen_random_uuid(),
         worker_id = p_worker_id,
         claimed_at = now(),
         heartbeat_at = now(),
         attempt_count = j.attempt_count + 1,
         updated_at = now()
    from candidate
   where j.id = candidate.id
  returning j.* into claimed;

  return claimed;
end;
$$;

revoke all on function public.claim_text_animation_job(text) from public, anon, authenticated;
grant execute on function public.claim_text_animation_job(text) to service_role;

create or replace function public.text_animation_job_heartbeat(
  p_job_id uuid,
  p_claim_token uuid,
  p_stage text default null,
  p_progress integer default null,
  p_message text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.text_animation_jobs
     set heartbeat_at = now(),
         stage = coalesce(p_stage, stage),
         progress = coalesce(least(greatest(p_progress, 0), 100), progress),
         stage_message = coalesce(p_message, stage_message),
         updated_at = now()
   where id = p_job_id
     and claim_token = p_claim_token
     and status = 'processing';
  return found;
end;
$$;

revoke all on function public.text_animation_job_heartbeat(uuid, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.text_animation_job_heartbeat(uuid, uuid, text, integer, text) to service_role;

-- GitHub Actions renderer dispatch (requires github_dispatch_token in Vault).
create table if not exists public.text_animation_dispatch_attempts (
  id bigint generated always as identity primary key,
  request_id bigint,
  source text not null default 'unknown',
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  http_status integer,
  error_message text
);

alter table public.text_animation_dispatch_attempts enable row level security;
revoke all on public.text_animation_dispatch_attempts from public, anon, authenticated;
grant all on public.text_animation_dispatch_attempts to service_role;

create or replace function public.text_animation_dispatch_renderer(p_source text default 'job-created')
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
    insert into public.text_animation_dispatch_attempts(source, error_message)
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
      'User-Agent', 'SBA-TextAnimation-Dispatcher'
    ),
    body := jsonb_build_object(
      'event_type', 'text-animation-render',
      'client_payload', jsonb_build_object('source', coalesce(p_source, 'unknown'))
    ),
    timeout_milliseconds := 5000
  );

  insert into public.text_animation_dispatch_attempts(source, request_id)
  values (coalesce(p_source, 'unknown'), v_request_id);

  return v_request_id;
exception when others then
  insert into public.text_animation_dispatch_attempts(source, error_message)
  values (coalesce(p_source, 'unknown'), left(sqlerrm, 1000));
  return null;
end;
$$;

revoke all on function public.text_animation_dispatch_renderer(text) from public, anon, authenticated;
grant execute on function public.text_animation_dispatch_renderer(text) to service_role;

create or replace function public.text_animation_jobs_dispatch_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    perform public.text_animation_dispatch_renderer('job-created');
  elsif new.status = 'queued' and old.status is distinct from new.status then
    perform public.text_animation_dispatch_renderer('job-requeued');
  end if;
  return new;
end;
$$;

drop trigger if exists text_animation_jobs_auto_dispatch on public.text_animation_jobs;
create trigger text_animation_jobs_auto_dispatch
after insert or update of status on public.text_animation_jobs
for each row execute function public.text_animation_jobs_dispatch_trigger();

-- Minute sweeper: re-dispatch while jobs wait and no worker has heartbeated
-- recently (covers missed repository_dispatch webhooks).
create or replace function public.text_animation_dispatch_sweeper()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.text_animation_jobs
     where status = 'queued'
        or (status = 'processing' and heartbeat_at < now() - interval '5 minutes')
  ) and not exists (
    select 1 from public.text_animation_jobs
     where status = 'processing' and heartbeat_at > now() - interval '90 seconds'
  ) and not exists (
    select 1 from public.text_animation_dispatch_attempts
     where created_at > now() - interval '90 seconds' and http_status = 204
  ) then
    perform public.text_animation_dispatch_renderer('sweeper');
  end if;
end;
$$;

revoke all on function public.text_animation_jobs_dispatch_trigger() from public, anon, authenticated;
revoke all on function public.text_animation_dispatch_sweeper() from public, anon, authenticated;

select cron.schedule(
  'text-animation-renderer-sweeper',
  '* * * * *',
  $$select public.text_animation_dispatch_sweeper();$$
);
