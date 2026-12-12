-- Extend SBA's existing upstream_template_jobs queue for Zach 3D.
-- This reuses the durable upstream-renderer job system rather than creating
-- a competing table. The generic upstream worker is explicitly kept away
-- from Zach jobs; the dedicated Zach worker claims only template_id=Zach.
alter table public.upstream_template_jobs
  drop constraint if exists upstream_template_jobs_template_id_check;
alter table public.upstream_template_jobs
  add constraint upstream_template_jobs_template_id_check
  check (template_id in (
    'kurzgesagt','dan-koe','breakdown','graph','map-route','low-poly','minecraft','minimalistic-graphics','zach-d-films'
  ));

alter table public.upstream_template_jobs
  drop constraint if exists upstream_template_jobs_status_check;
alter table public.upstream_template_jobs
  add constraint upstream_template_jobs_status_check
  check (status in ('queued','processing','awaiting_review','completed','failed','cancelled'));

alter table public.upstream_template_jobs
  add column if not exists topic text,
  add column if not exists request jsonb,
  add column if not exists script jsonb,
  add column if not exists scene_plan jsonb,
  add column if not exists asset_substitutions jsonb not null default '[]'::jsonb,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users(id) on delete set null,
  add column if not exists progress integer not null default 0,
  add column if not exists current_scene integer,
  add column if not exists total_scenes integer,
  add column if not exists max_attempts integer not null default 5,
  add column if not exists cancel_requested boolean not null default false,
  add column if not exists idempotency_key text,
  add column if not exists completed_at timestamptz;

alter table public.upstream_template_jobs
  drop constraint if exists upstream_template_jobs_progress_check;
alter table public.upstream_template_jobs
  add constraint upstream_template_jobs_progress_check check (progress between 0 and 100);

drop index if exists public.idx_upstream_template_jobs_idempotency;
create unique index idx_upstream_template_jobs_idempotency
  on public.upstream_template_jobs(created_by, template_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists idx_zach_3d_jobs_queue
  on public.upstream_template_jobs(created_at)
  where template_id = 'zach-d-films' and status in ('queued','processing');

grant select, insert, update on public.upstream_template_jobs to service_role;

-- Keep the existing generic upstream worker from accidentally claiming a Zach job.
create or replace function public.claim_upstream_template_job(p_worker_id text)
returns setof public.upstream_template_jobs
language plpgsql security invoker set search_path = public
as $$
begin
  return query
  with candidate as (
    select id from public.upstream_template_jobs
    where template_id <> 'zach-d-films'
      and (status = 'queued'
       or (status = 'processing' and (heartbeat_at is null or heartbeat_at < now() - interval '10 minutes')))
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

create or replace function public.claim_zach_3d_job(p_worker_id text)
returns setof public.upstream_template_jobs
language plpgsql security invoker set search_path = public
as $$
begin
  update public.upstream_template_jobs
  set status = 'failed', stage = 'failed', progress = 100,
      stage_message = 'Worker lease expired after the maximum retry count.',
      error_message = coalesce(error_message, 'Worker heartbeat expired; retry limit reached.'),
      claim_token = null, worker_id = null, claimed_at = null, heartbeat_at = null,
      updated_at = now()
  where template_id = 'zach-d-films' and status = 'processing'
    and attempt_count >= max_attempts
    and (heartbeat_at is null or heartbeat_at < now() - interval '10 minutes');

  return query
  with candidate as (
    select id from public.upstream_template_jobs
    where template_id = 'zach-d-films' and cancel_requested = false
      and attempt_count < max_attempts
      and (status = 'queued' or (status = 'processing' and (heartbeat_at is null or heartbeat_at < now() - interval '10 minutes')))
    order by created_at asc
    for update skip locked limit 1
  )
  update public.upstream_template_jobs j
  set status = 'processing', stage = 'generating_script',
      progress = greatest(j.progress, 1),
      stage_message = 'Generating the Zach 3D explainer script.',
      claim_token = gen_random_uuid(),
      worker_id = left(coalesce(p_worker_id, 'zach-3d-worker'), 120),
      claimed_at = now(), heartbeat_at = now(),
      attempt_count = j.attempt_count + 1, updated_at = now()
  from candidate c where j.id = c.id
  returning j.*;
end;
$$;

revoke all on function public.claim_upstream_template_job(text) from public, anon, authenticated;
grant execute on function public.claim_upstream_template_job(text) to service_role;
revoke all on function public.claim_zach_3d_job(text) from public, anon, authenticated;
grant execute on function public.claim_zach_3d_job(text) to service_role;
