-- Durable queue for the original vendored Claude Animation Skills renderers.
-- Rendering happens on the existing local-video-renderer host, never in a Vercel request.
create table if not exists public.upstream_template_jobs (
  id uuid primary key default gen_random_uuid(),
  template_id text not null check (template_id in (
    'kurzgesagt','dan-koe','breakdown','graph','map-route','low-poly','minecraft','minimalistic-graphics'
  )),
  title text not null,
  spec jsonb not null,
  status text not null default 'queued' check (status in ('queued','processing','completed','failed')),
  stage text not null default 'queued',
  stage_message text,
  video_url text,
  storage_path text,
  storage_provider text,
  bytes bigint,
  duration_seconds numeric,
  knowledge_asset_id uuid references public.knowledge_assets(id) on delete set null,
  content_asset_id uuid references public.content_assets(id) on delete set null,
  media_file_id uuid references public.media_files(id) on delete set null,
  error_message text,
  created_by uuid references auth.users(id) on delete set null,
  claim_token uuid,
  worker_id text,
  claimed_at timestamptz,
  heartbeat_at timestamptz,
  attempt_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_upstream_template_jobs_queue
  on public.upstream_template_jobs(created_at)
  where status in ('queued','processing');
alter table public.upstream_template_jobs enable row level security;
grant select, insert, update on public.upstream_template_jobs to service_role;
drop policy if exists "Admins can read upstream template jobs" on public.upstream_template_jobs;
create policy "Admins can read upstream template jobs" on public.upstream_template_jobs
  for select using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "Admins can create upstream template jobs" on public.upstream_template_jobs;
create policy "Admins can create upstream template jobs" on public.upstream_template_jobs
  for insert with check (created_by = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "Admins can update upstream template jobs" on public.upstream_template_jobs;
create policy "Admins can update upstream template jobs" on public.upstream_template_jobs
  for update using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

create or replace function public.claim_upstream_template_job(p_worker_id text)
returns setof public.upstream_template_jobs
language plpgsql security invoker set search_path = public
as $$
begin
  return query
  with candidate as (
    select id from public.upstream_template_jobs
    where status = 'queued'
       or (status = 'processing' and (heartbeat_at is null or heartbeat_at < now() - interval '10 minutes'))
    order by created_at asc
    for update skip locked limit 1
  )
  update public.upstream_template_jobs j
  set status = 'processing', stage = 'rendering',
      stage_message = 'Original upstream renderer is building the video',
      claim_token = gen_random_uuid(),
      worker_id = left(coalesce(p_worker_id, 'upstream-template-worker'), 120),
      claimed_at = now(), heartbeat_at = now(),
      attempt_count = j.attempt_count + 1, updated_at = now()
  from candidate c where j.id = c.id
  returning j.*;
end;
$$;
revoke all on function public.claim_upstream_template_job(text) from public, anon, authenticated;
grant execute on function public.claim_upstream_template_job(text) to service_role;
