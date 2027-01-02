-- Restrict internal video-worker SECURITY DEFINER functions.
-- Trigger functions are invoked by PostgreSQL triggers and do not need direct
-- EXECUTE privileges. Queue claim/dispatch sweepers are internal worker paths.
revoke all on function public.claim_motion_job_by_id(text, uuid) from public, anon, authenticated;
grant execute on function public.claim_motion_job_by_id(text, uuid) to service_role;

revoke all on function public.text_animation_jobs_dispatch_trigger() from public, anon, authenticated;
revoke all on function public.text_animation_dispatch_sweeper() from public, anon, authenticated;

revoke all on function public.mixed_visual_jobs_dispatch_trigger() from public, anon, authenticated;
revoke all on function public.mixed_visual_dispatch_sweeper() from public, anon, authenticated;
