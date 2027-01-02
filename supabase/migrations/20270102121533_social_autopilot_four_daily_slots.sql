-- Social Autopilot: durable idempotency ledger for the four daily WAT publishing slots.
create table if not exists public.social_autopilot_runs (
  id uuid primary key default gen_random_uuid(),
  slot_key text not null unique,
  local_date date not null,
  slot_hour integer not null check (slot_hour in (0, 9, 16, 18)),
  scheduled_at timestamptz not null,
  format_hint text not null,
  status text not null default 'processing' check (status in ('processing','completed','failed')),
  attempt_count integer not null default 1,
  knowledge_asset_id uuid references public.knowledge_assets(id) on delete set null,
  content_asset_ids uuid[] not null default '{}',
  publish_job_count integer not null default 0,
  error_message text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists social_autopilot_runs_recent_idx
  on public.social_autopilot_runs (created_at desc);
create index if not exists social_autopilot_runs_status_idx
  on public.social_autopilot_runs (status, scheduled_at);

alter table public.social_autopilot_runs enable row level security;
revoke all on public.social_autopilot_runs from public, anon, authenticated;
grant select, insert, update on public.social_autopilot_runs to service_role;

comment on table public.social_autopilot_runs is
  'Idempotency and retry ledger for autonomous SBA social posts. One row per Nigeria-time daily slot.';
