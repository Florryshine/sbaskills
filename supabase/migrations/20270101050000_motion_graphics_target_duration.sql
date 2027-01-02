-- Motion Graphics: target runtime + targeted job claim.
--
-- 1. target_duration_seconds on motion_projects: optional requested runtime
--    (30..600s). The worker uses it to size the generated script; an
--    explicitly supplied script is honoured as-is.
-- 2. claim_motion_job_by_id: lets a workflow_dispatch run target one specific
--    job instead of draining the queue (the motion-graphics-worker.yml
--    job_id input was previously ignored).

alter table if exists motion_projects
  add column if not exists target_duration_seconds integer
  check (target_duration_seconds is null or (target_duration_seconds between 30 and 600));

create or replace function claim_motion_job_by_id(p_worker_id text, p_job_id uuid)
returns motion_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed motion_jobs;
begin
  if p_job_id is null then
    raise exception 'claim_motion_job_by_id requires a job id.';
  end if;

  -- Reclaim the job only when it is queued, or when a previous worker died
  -- (no heartbeat for 5 minutes) and the attempt budget is not exhausted.
  update motion_jobs
     set status = 'processing',
         stage = coalesce(stage, 'claimed'),
         stage_message = 'Claimed by worker ' || p_worker_id,
         claim_token = gen_random_uuid(),
         worker_id = p_worker_id,
         claimed_at = now(),
         heartbeat_at = now(),
         attempt_count = coalesce(attempt_count, 0) + 1,
         updated_at = now()
   where id = p_job_id
     and job_type in ('direction', 'render')
     and (
       status = 'queued'
       or (
         status = 'processing'
         and coalesce(heartbeat_at, claimed_at, created_at) < now() - interval '5 minutes'
         and coalesce(attempt_count, 0) < max_attempts
       )
     )
  returning * into claimed;

  if claimed.id is null then
    raise exception 'Job % is not claimable (wrong status, lease held by a live worker, or attempts exhausted).', p_job_id;
  end if;
  return claimed;
end;
$$;

revoke all on function claim_motion_job_by_id(text, uuid) from public, anon, authenticated;
grant execute on function claim_motion_job_by_id(text, uuid) to service_role;
