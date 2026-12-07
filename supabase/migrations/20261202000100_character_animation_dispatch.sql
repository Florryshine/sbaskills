-- Character Animation worker dispatch.
-- Extends sba_dispatch_worker's engine allow-list (previous definition: 20261124150000) with
-- 'character-animation' and dispatches the worker when a job is queued. Idempotent; no data changes.
-- Requires the Vault secret `github_dispatch_token` (see docs/ops/WORKER_DISPATCH_SETUP.md).

create or replace function public.sba_dispatch_worker(
  p_engine text,
  p_event_type text,
  p_source text default 'job-created'
)
returns bigint
language plpgsql
security definer
set search_path = public, vault, net, pg_temp
as $$
declare
  v_token text;
  v_request_id bigint;
begin
  if p_engine not in ('image-explainer-narration', 'image-explainer-render', 'cartoon', 'character-animation') then
    raise exception 'Unsupported worker engine: %', p_engine;
  end if;

  select decrypted_secret into v_token
  from vault.decrypted_secrets
  where name = 'github_dispatch_token'
  limit 1;

  if coalesce(v_token, '') = '' then
    insert into public.sba_worker_dispatch_attempts(engine, event_type, source, error_message)
    values (p_engine, p_event_type, coalesce(p_source, 'unknown'),
      'missing_token: add github_dispatch_token to Supabase Vault');
    return null;
  end if;

  v_request_id := net.http_post(
    url := 'https://api.github.com/repos/Florryshine/sbaskills/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_token,
      'Accept', 'application/vnd.github+json',
      'Content-Type', 'application/json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'SBA-Worker-Dispatcher'
    ),
    body := jsonb_build_object(
      'event_type', p_event_type,
      'client_payload', jsonb_build_object('engine', p_engine, 'source', coalesce(p_source, 'unknown'))
    ),
    timeout_milliseconds := 5000
  );

  insert into public.sba_worker_dispatch_attempts(engine, event_type, source, request_id)
  values (p_engine, p_event_type, coalesce(p_source, 'unknown'), v_request_id);

  return v_request_id;
exception when others then
  insert into public.sba_worker_dispatch_attempts(engine, event_type, source, error_message)
  values (p_engine, p_event_type, coalesce(p_source, 'unknown'), left(sqlerrm, 1000));
  return null;
end;
$$;

revoke all on function public.sba_dispatch_worker(text, text, text) from public, anon, authenticated;
grant execute on function public.sba_dispatch_worker(text, text, text) to service_role;

create or replace function public.character_jobs_dispatch_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'queued' and (tg_op = 'INSERT' or old.status is distinct from 'queued') then
    perform public.sba_dispatch_worker('character-animation', 'character-job', 'job-queued');
  end if;
  return new;
end;
$$;

drop trigger if exists character_jobs_dispatch on public.character_animation_jobs;
create trigger character_jobs_dispatch
  after insert or update of status on public.character_animation_jobs
  for each row execute function public.character_jobs_dispatch_trigger();
