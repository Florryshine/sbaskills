-- Keep the legacy original-upstream renderer away from templates with dedicated workers.
-- Zach 3D and Stick Figure 2D each have their own claim RPC and Actions workflow.
-- Without this filter, claim_upstream_template_job() could steal a Stick Figure job
-- from claim_stick_figure_job(), because both queues share upstream_template_jobs.

create or replace function public.claim_upstream_template_job(p_worker_id text)
returns setof public.upstream_template_jobs
language plpgsql security invoker set search_path = public
as $$
begin
  return query
  with candidate as (
    select id
    from public.upstream_template_jobs
    where template_id not in ('zach-d-films', 'stick-figure')
      and cancel_requested = false
      and attempt_count < coalesce(max_attempts, 3)
      and (
        status = 'queued'
        or (status = 'processing' and (heartbeat_at is null or heartbeat_at < now() - interval '10 minutes'))
      )
    order by created_at asc
    for update skip locked
    limit 1
  )
  update public.upstream_template_jobs j
  set status = 'processing',
      stage = 'rendering',
      stage_message = 'Original upstream renderer is building the video',
      claim_token = gen_random_uuid(),
      worker_id = left(coalesce(p_worker_id, 'upstream-template-worker'), 120),
      claimed_at = now(),
      heartbeat_at = now(),
      attempt_count = j.attempt_count + 1,
      updated_at = now()
  from candidate c
  where j.id = c.id
  returning j.*;
end;
$$;

revoke all on function public.claim_upstream_template_job(text) from public, anon, authenticated;
grant execute on function public.claim_upstream_template_job(text) to service_role;
