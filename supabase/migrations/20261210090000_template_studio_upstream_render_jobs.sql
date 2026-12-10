-- Template Studio: durable queue for the original upstream HyperFrames renderers.
-- Additive only. Existing Remotion previews and animation engines remain unchanged.

create table if not exists public.template_render_jobs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  template_id text not null check (template_id in (
    'kurzgesagt','dan-koe','breakdown','graph','map-route','low-poly','minecraft','minimalistic-graphics'
  )),
  spec jsonb not null,
  status text not null default 'queued' check (status in ('queued','rendering','uploading','ready','failed')),
  stage text not null default 'queued',
  stage_message text,
  stage_updated_at timestamptz not null default now(),
  video_url text,
  storage_path text,
  file_size_bytes bigint,
  duration_seconds numeric,
  error_message text,
  created_by uuid references auth.users(id) on delete set null,
  knowledge_asset_id uuid references public.knowledge_assets(id) on delete set null,
  content_asset_id uuid references public.content_assets(id) on delete set null,
  media_file_id uuid references public.media_files(id) on delete set null,
  claim_token uuid,
  worker_id text,
  claimed_at timestamptz,
  heartbeat_at timestamptz,
  attempt_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.template_render_jobs is
  'Template Studio jobs executed by the dedicated upstream HyperFrames/Three.js worker. Output is registered in content_assets and media_files.';

alter table public.template_render_jobs enable row level security;
-- The authenticated admin API and isolated worker use the server-side service role.
-- No direct anon/authenticated table grants are needed; RLS remains enabled as defence in depth.
grant select, insert, update on table public.template_render_jobs to service_role;
drop policy if exists "Admins can read template render jobs" on public.template_render_jobs;
create policy "Admins can read template render jobs" on public.template_render_jobs
  for select to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "Admins can insert template render jobs" on public.template_render_jobs;
create policy "Admins can insert template render jobs" on public.template_render_jobs
  for insert to authenticated with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));
drop policy if exists "Admins can update template render jobs" on public.template_render_jobs;
create policy "Admins can update template render jobs" on public.template_render_jobs
  for update to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

create index if not exists idx_template_render_jobs_queue
  on public.template_render_jobs (created_at)
  where status in ('queued','rendering','uploading');

create or replace function public.claim_template_render_job(p_worker_id text)
returns setof public.template_render_jobs
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.template_render_jobs
  set status = 'failed', stage = 'failed',
      stage_message = 'Worker stopped responding repeatedly',
      error_message = 'Worker lease expired after three attempts. Use Retry to enqueue this render again.',
      claim_token = null, worker_id = null, claimed_at = null, heartbeat_at = null,
      stage_updated_at = now(), updated_at = now()
  where status in ('rendering','uploading')
    and claim_token is not null
    and (heartbeat_at is null or heartbeat_at < now() - interval '5 minutes')
    and attempt_count >= 3;

  return query
  with candidate as (
    select id from public.template_render_jobs
    where (
      status = 'queued'
      or (status in ('rendering','uploading') and (
        claim_token is null or heartbeat_at is null or heartbeat_at < now() - interval '5 minutes'
      ))
    )
    and attempt_count < 3
    order by created_at asc
    for update skip locked
    limit 1
  )
  update public.template_render_jobs job
  set status = 'rendering', stage = 'rendering',
      stage_message = 'Renderer claimed the job',
      stage_updated_at = now(),
      claim_token = gen_random_uuid(),
      worker_id = left(coalesce(p_worker_id,'template-studio-worker'),120),
      claimed_at = now(), heartbeat_at = now(),
      attempt_count = job.attempt_count + 1,
      updated_at = now()
  from candidate
  where job.id = candidate.id
  returning job.*;
end;
$$;

revoke all on function public.claim_template_render_job(text) from public, anon, authenticated;
grant execute on function public.claim_template_render_job(text) to service_role;
