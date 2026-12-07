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

-- Service-role only: admin API routes and GitHub Actions workers use the
-- service-role client. Do not add a permissive authenticated policy here.
drop policy if exists character_animation_jobs_admin_all on public.character_animation_jobs;
revoke all on public.character_animation_jobs from anon, authenticated;
grant all on public.character_animation_jobs to service_role;

-- Worker claim support (mirrors the stickman worker contract).
alter table public.character_animation_jobs
  add column if not exists claim_token text;
