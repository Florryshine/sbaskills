-- 20261230120000_lesson_video_engine.sql
-- Lesson Video Engine: the orchestrating "topic in -> finished
-- educational video out" engine. Job table cloned from the whiteboard
-- engine contract (20261113_whiteboard_engine_jobs.sql + the 20261115
-- observability columns) so ops stay consistent across engines.

create table if not exists public.lesson_video_jobs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- request
  topic text not null,
  subject text,
  audience text default 'secondary school students',
  style text default 'explainer',
  aspect text default '16:9' check (aspect in ('16:9', '9:16', '1:1')),
  duration_seconds int default 120 check (duration_seconds between 30 and 600),
  knowledge_asset_id uuid references public.knowledge_assets (id),

  -- pipeline artifacts
  status text not null default 'queued'
    check (status in ('queued', 'researching', 'planning', 'narrating', 'timeline', 'rendering', 'uploading', 'ready', 'failed')),
  stage text default 'queued',
  stage_message text,
  stage_updated_at timestamptz default now(),
  project jsonb,
  topic_model jsonb,
  manifest jsonb,
  timeline jsonb,
  audio_files jsonb,
  providers jsonb,
  warnings jsonb,
  estimated_duration_seconds numeric,

  -- delivery
  video_url text,
  storage_path text,
  storage_provider text,
  content_asset_id uuid,
  media_file_id uuid,

  -- durable-queue lease columns (whiteboard contract)
  claim_token uuid,
  worker_id text,
  claimed_at timestamptz,
  heartbeat_at timestamptz,
  attempt_count int not null default 0,
  error_message text
);

create index if not exists lesson_video_jobs_status_created_idx
  on public.lesson_video_jobs (status, created_at desc);

-- Worker liveness (admin "is a worker online" check).
create table if not exists public.lesson_video_workers (
  id bigint generated always as identity primary key,
  worker_id text unique not null,
  hostname text,
  pid int,
  current_job_id uuid,
  last_seen_at timestamptz not null default now()
);

-- Atomic claim: SKIP LOCKED + stale-lease takeover + 3-strike poison pill.
create or replace function public.claim_lesson_video_job(p_worker_id text)
returns table (
  id uuid, topic text, subject text, audience text, style text, aspect text,
  duration_seconds int, knowledge_asset_id uuid,
  status text, stage text, stage_message text,
  project jsonb, topic_model jsonb, manifest jsonb, timeline jsonb, audio_files jsonb,
  providers jsonb, warnings jsonb, estimated_duration_seconds numeric,
  claim_token uuid
)
language plpgsql
security definer
as $$
declare
  claimed record;
  v_token uuid := gen_random_uuid();
begin
  -- Reclaim a job whose worker died mid-render (lease older than 5 min),
  -- after bumping its attempt count (3-strike poison pill).
  update public.lesson_video_jobs j
     set attempt_count = j.attempt_count + 1,
         worker_id = p_worker_id,
         claim_token = v_token,
         claimed_at = now(),
         heartbeat_at = now(),
         status = 'narrating',
         stage = coalesce(j.stage, 'queued'),
         updated_at = now()
   where j.id in (
     select id from public.lesson_video_jobs
      where status in ('queued', 'researching', 'planning', 'narrating', 'timeline', 'rendering', 'uploading')
        and (heartbeat_at is null or heartbeat_at < now() - interval '5 minutes')
      order by created_at asc
      for update skip locked
      limit 1
   )
  returning j.* into claimed;

  if claimed is null then
    -- No stale lease to take over: claim a fresh queued job.
    update public.lesson_video_jobs j
       set worker_id = p_worker_id,
           claim_token = v_token,
           claimed_at = now(),
           heartbeat_at = now(),
           status = 'researching',
           stage = 'researching',
           stage_message = 'Claimed by worker',
           stage_updated_at = now(),
           updated_at = now()
     where j.id in (
       select id from public.lesson_video_jobs
        where status = 'queued'
        order by created_at asc
        for update skip locked
        limit 1
     )
    returning j.* into claimed;
  end if;

  if claimed is null then
    if (select max(attempt_count) from public.lesson_video_jobs
        where status in ('queued','researching','planning','narrating','timeline','rendering','uploading')) >= 3 then
      update public.lesson_video_jobs
         set status = 'failed', error_message = 'Exceeded maximum attempts (3)',
             stage = 'failed', stage_updated_at = now()
       where status in ('queued','researching','planning','narrating','timeline','rendering','uploading')
         and attempt_count >= 3;
    end if;
    return;
  end if;

  return query
    select claimed.id, claimed.topic, claimed.subject, claimed.audience, claimed.style,
           claimed.aspect, claimed.duration_seconds, claimed.knowledge_asset_id,
           claimed.status, claimed.stage, claimed.stage_message,
           claimed.project, claimed.topic_model, claimed.manifest, claimed.timeline,
           claimed.audio_files, claimed.providers, claimed.warnings,
           claimed.estimated_duration_seconds, claimed.claim_token;
end;
$$;

-- Retry from the admin UI: resume at the furthest saved artifact.
create or replace function public.retry_lesson_video_job(p_job_id uuid)
returns void
language plpgsql
security definer
as $$
begin
  update public.lesson_video_jobs
     set status = 'queued',
         stage = 'queued',
         stage_message = 'Re-queued for retry',
         stage_updated_at = now(),
         error_message = null,
         claim_token = null,
         worker_id = null,
         claimed_at = null,
         heartbeat_at = null,
         attempt_count = 0,
         updated_at = now()
   where id = p_job_id;
end;
$$;

alter table public.lesson_video_jobs enable row level security;
alter table public.lesson_video_workers enable row level security;
-- No public policies: the table is admin/service-role only (finished
-- videos surface through content_assets/media_files like every engine).
