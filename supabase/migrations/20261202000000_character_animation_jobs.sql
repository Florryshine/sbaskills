-- ─── Camera-Directed Character Animation Engine ──────────────────────────
-- Run in the Supabase SQL Editor. Safe to re-run.
-- One row per animation job. The project JSON is the single source of truth:
-- it drives the editor preview, the parser output and the Remotion render.

create table if not exists public.character_animation_jobs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  title text not null default 'Untitled animation',
  -- queued | rendering | completed | failed
  status text not null default 'queued',
  stage text not null default 'queued',
  stage_message text,
  script_text text,
  project jsonb not null default '{}'::jsonb,
  audio_files jsonb not null default '[]'::jsonb,
  video_url text,
  thumb_url text,
  duration_seconds numeric,
  orientation text not null default '16:9',
  resolution text not null default '1080p',
  error_message text,
  attempt_count int not null default 0,
  worker_id text,
  claimed_at timestamptz,
  heartbeat_at timestamptz
);

create index if not exists character_animation_jobs_created_idx
  on public.character_animation_jobs (created_at desc);

alter table public.character_animation_jobs enable row level security;

-- Service-role only: all access goes through admin API routes (requireAdminApi) and the worker.
-- The earlier draft of this migration created a permissive "using (true)" policy; remove it if present.
drop policy if exists character_animation_jobs_admin_all on public.character_animation_jobs;
revoke all on public.character_animation_jobs from anon, authenticated;
grant all on public.character_animation_jobs to service_role;

-- Worker claim support (mirrors the stickman worker contract).
alter table public.character_animation_jobs
  add column if not exists claim_token text;

-- Atomic claim with lease recovery (replaces the worker's non-atomic update().limit(1)).
-- Stale 'rendering' jobs (no heartbeat for p_lease_seconds) are re-queued up to p_max_attempts,
-- then failed with a clear message. Safe to re-run.
create or replace function public.claim_character_job(
  p_worker_id text,
  p_lease_seconds integer default 600,
  p_max_attempts integer default 3
)
returns setof public.character_animation_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.character_animation_jobs
     set status = 'failed', stage = 'failed', claim_token = null,
         error_message = coalesce(error_message, 'Worker lease expired and the maximum number of attempts was reached.'),
         updated_at = now()
   where status = 'rendering'
     and heartbeat_at < now() - make_interval(secs => p_lease_seconds)
     and attempt_count >= p_max_attempts;

  return query
  with next as (
    select id from public.character_animation_jobs
     where attempt_count < p_max_attempts
       and (status = 'queued'
            or (status = 'rendering' and heartbeat_at < now() - make_interval(secs => p_lease_seconds)))
     order by created_at asc
     limit 1
     for update skip locked
  )
  update public.character_animation_jobs j
     set status = 'rendering', stage = 'rendering', stage_message = 'Claimed by worker',
         claim_token = gen_random_uuid()::text, worker_id = p_worker_id,
         claimed_at = now(), heartbeat_at = now(), attempt_count = j.attempt_count + 1,
         error_message = null, updated_at = now()
    from next
   where j.id = next.id
  returning j.*;
end;
$$;

revoke all on function public.claim_character_job(text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_character_job(text, integer, integer) to service_role;
