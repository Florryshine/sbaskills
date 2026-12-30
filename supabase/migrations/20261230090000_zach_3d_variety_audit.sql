-- Zach 3D semantic-variety audit: store the variety score, findings and the
-- deterministic repairs applied to a generated scene plan so admins can see
-- how visually varied the approved plan is before rendering.
alter table upstream_template_jobs
  add column if not exists variety_audit jsonb not null default '{}'::jsonb,
  add column if not exists variety_repairs jsonb not null default '[]'::jsonb;
