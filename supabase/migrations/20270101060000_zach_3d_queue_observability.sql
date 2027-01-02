-- Zach 3D queue observability.
--
-- The admin UI could not distinguish "worker busy" from "the queue is not
-- being polled at all" — the classic cause of jobs sitting in `queued`
-- forever (no repository_dispatch token configured anywhere and the
-- scheduled workflow not running). This adds the same worker-liveness table
-- the whiteboard, stickman, motion and visual-learning engines already have.

create table if not exists zach_3d_workers (
  worker_id text primary key,
  last_seen_at timestamptz not null default now(),
  current_job_id uuid,
  info jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_zach_3d_workers_seen
  on zach_3d_workers(last_seen_at desc);

alter table zach_3d_workers enable row level security;

create policy "service role manages zach worker liveness"
  on zach_3d_workers for all
  to service_role
  using (true)
  with check (true);

-- Admins (via the admin API which runs as service role) read the table; no
-- anon/student access is granted.
grant select on zach_3d_workers to service_role;
