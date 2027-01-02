-- Template Studio: genuine topic-to-video production.
--
-- 1. Fixes the template_id check constraint: the catalog has 13 templates but
--    the original constraint only allowed 8, so queuing anthropic, ps2,
--    roblox, sims or vox failed the insert with a 500 from the studio.
-- 2. Adds topic-video columns: the worker now plans a script + storyboard and
--    renders a narrated, multi-scene video in the template's visual language
--    (mode 'topic'), while the original single-clip spec mode stays intact.

alter table if exists public.template_render_jobs
  drop constraint if exists template_render_jobs_template_id_check;

alter table if exists public.template_render_jobs
  add constraint template_render_jobs_template_id_check
  check (template_id in (
    'kurzgesagt', 'dan-koe', 'breakdown', 'graph', 'map-route', 'low-poly',
    'minecraft', 'minimalistic-graphics', 'anthropic', 'ps2', 'roblox', 'sims', 'vox'
  ));

alter table if exists public.template_render_jobs
  add column if not exists mode text not null default 'spec'
    check (mode in ('spec', 'topic'));

alter table if exists public.template_render_jobs
  add column if not exists topic text;

alter table if exists public.template_render_jobs
  add column if not exists target_duration_seconds integer
    check (target_duration_seconds is null or (target_duration_seconds between 15 and 600));

alter table if exists public.template_render_jobs
  add column if not exists orientation text not null default '9:16'
    check (orientation in ('9:16', '16:9', '1:1'));

alter table if exists public.template_render_jobs
  add column if not exists voice_id text not null default 'host_a';

alter table if exists public.template_render_jobs
  add column if not exists plan jsonb;

alter table if exists public.template_render_jobs
  add column if not exists narration jsonb;

alter table if exists public.template_render_jobs
  add column if not exists audio_meta jsonb;

alter table if exists public.template_render_jobs
  add column if not exists current_scene integer;

alter table if exists public.template_render_jobs
  add column if not exists total_scenes integer;

-- The claim RPC already handles stale-lease takeover and the attempt budget;
-- topic jobs simply carry more production state through the same lifecycle.
