-- Repair the live upstream queue contract for the dedicated Stick Figure worker.
-- Keep the topic field explicit: the API and worker use it independently of title/spec.
alter table public.upstream_template_jobs
  add column if not exists topic text;

-- This follow-up is safe after the original Stick Figure migration and keeps the
-- generic upstream worker from stealing Stick Figure jobs.
alter table public.upstream_template_jobs
  drop constraint if exists upstream_template_jobs_template_id_check;

alter table public.upstream_template_jobs
  add constraint upstream_template_jobs_template_id_check
  check (template_id in (
    'kurzgesagt','dan-koe','breakdown','graph','map-route','low-poly','minecraft',
    'minimalistic-graphics','zach-d-films','stick-figure'
  ));

create index if not exists idx_stick_figure_jobs_queue
  on public.upstream_template_jobs(created_at)
  where template_id = 'stick-figure' and status in ('queued','processing');

create or replace function public.claim_upstream_template_job(p_worker_id text)
returns setof public.upstream_template_jobs
language plpgsql security invoker set search_path = public
as $$
begin
  return query
  with candidate as (
    select id from public.upstream_template_jobs
    where template_id not in ('zach-d-films','stick-figure')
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

create or replace function public.claim_stick_figure_job(p_worker_id text)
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
  where template_id = 'stick-figure' and status = 'processing'
    and attempt_count >= max_attempts
    and (heartbeat_at is null or heartbeat_at < now() - interval '10 minutes');

  return query
  with candidate as (
    select id from public.upstream_template_jobs
    where template_id = 'stick-figure' and cancel_requested = false
      and attempt_count < max_attempts
      and (status = 'queued' or (status = 'processing' and (heartbeat_at is null or heartbeat_at < now() - interval '10 minutes')))
    order by created_at asc
    for update skip locked limit 1
  )
  update public.upstream_template_jobs j
  set status = 'processing', stage = case when j.approved_at is null then 'generating_script' else 'narrating' end,
      progress = greatest(j.progress, 1),
      stage_message = case when j.approved_at is null then 'Generating the Stick Figure story and visual plan.' else 'Preparing narration and animation.' end,
      claim_token = gen_random_uuid(),
      worker_id = left(coalesce(p_worker_id, 'stick-figure-worker'), 120),
      claimed_at = now(), heartbeat_at = now(),
      attempt_count = j.attempt_count + 1, updated_at = now()
  from candidate c where j.id = c.id
  returning j.*;
end;
$$;

revoke all on function public.claim_upstream_template_job(text) from public, anon, authenticated;
grant execute on function public.claim_upstream_template_job(text) to service_role;
revoke all on function public.claim_stick_figure_job(text) from public, anon, authenticated;
grant execute on function public.claim_stick_figure_job(text) to service_role;
