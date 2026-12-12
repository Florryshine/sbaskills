-- Dedicated durable queue for the original Zach 3D Films renderer.
-- The API only creates jobs; a persistent renderer worker performs all AI, TTS,
-- Three.js/Playwright rendering, FFmpeg muxing and verified storage uploads.
create table if not exists public.zach_3d_jobs (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users(id) on delete set null,
  idempotency_key text unique,
  topic text not null,
  request jsonb not null,
  script jsonb,
  scene_plan jsonb,
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  status text not null default 'queued'
    check (status in ('queued','processing','awaiting_review','completed','failed','cancelled')),
  stage text not null default 'queued',
  progress integer not null default 0 check (progress between 0 and 100),
  stage_message text,
  current_scene integer,
  total_scenes integer,
  video_url text,
  storage_provider text,
  storage_path text,
  bytes bigint,
  duration_seconds numeric,
  error_details text,
  attempt_count integer not null default 0,
  max_attempts integer not null default 5,
  claim_token uuid,
  worker_id text,
  claimed_at timestamptz,
  heartbeat_at timestamptz,
  cancel_requested boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_zach_3d_jobs_queue
  on public.zach_3d_jobs(created_at)
  where status in ('queued','processing');
create index if not exists idx_zach_3d_jobs_owner
  on public.zach_3d_jobs(created_by, created_at desc);

alter table public.zach_3d_jobs enable row level security;
grant select, insert, update on public.zach_3d_jobs to authenticated;
grant select, insert, update, delete on public.zach_3d_jobs to service_role;

drop policy if exists "Admins can read Zach 3D jobs" on public.zach_3d_jobs;
create policy "Admins can read Zach 3D jobs" on public.zach_3d_jobs
  for select using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "Admins can create Zach 3D jobs" on public.zach_3d_jobs;
create policy "Admins can create Zach 3D jobs" on public.zach_3d_jobs
  for insert with check (created_by = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "Admins can update Zach 3D jobs" on public.zach_3d_jobs;
create policy "Admins can update Zach 3D jobs" on public.zach_3d_jobs
  for update using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

create or replace function public.claim_zach_3d_job(p_worker_id text)
returns setof public.zach_3d_jobs
language plpgsql security invoker set search_path = public
as $$
begin
  update public.zach_3d_jobs
  set status = 'failed', stage = 'failed', progress = 100,
      stage_message = 'Worker lease expired after the maximum retry count.',
      error_details = coalesce(error_details, 'Worker heartbeat expired; retry limit reached.'),
      claim_token = null, worker_id = null, claimed_at = null, heartbeat_at = null,
      updated_at = now()
  where status = 'processing' and attempt_count >= max_attempts
    and (heartbeat_at is null or heartbeat_at < now() - interval '10 minutes');

  return query
  with candidate as (
    select id from public.zach_3d_jobs
    where cancel_requested = false and attempt_count < max_attempts
      and (status = 'queued' or (status = 'processing' and (heartbeat_at is null or heartbeat_at < now() - interval '10 minutes')))
    order by created_at asc
    for update skip locked limit 1
  )
  update public.zach_3d_jobs j
  set status = 'processing', stage = 'generating_script',
      progress = greatest(j.progress, 1),
      stage_message = 'Generating the explainer script.',
      claim_token = gen_random_uuid(),
      worker_id = left(coalesce(p_worker_id, 'zach-3d-worker'), 120),
      claimed_at = now(), heartbeat_at = now(),
      attempt_count = j.attempt_count + 1, updated_at = now()
  from candidate c where j.id = c.id
  returning j.*;
end;
$$;

revoke all on function public.claim_zach_3d_job(text) from public, anon, authenticated;
grant execute on function public.claim_zach_3d_job(text) to service_role;
