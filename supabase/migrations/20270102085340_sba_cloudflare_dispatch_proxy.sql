-- Supabase -> Cloudflare -> GitHub repository_dispatch proxy.
-- GitHub PAT stays in Cloudflare; Supabase Vault stores only a separate shared key.

create or replace function public.sba_dispatch_via_cloudflare(p_event_type text, p_client_payload jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer
set search_path to public, vault, net, pg_temp
as $$
declare v_secret text; v_request_id bigint;
begin
  if p_event_type not in (
    'cartoon-job','character-job','image-explainer-narration','image-explainer-render',
    'motion-graphics-render','music-audio-production-job','music-render-job',
    'stick-figure-job','stickman-job','tegaki-job','visual-learning-render',
    'whiteboard-job','zach-3d-job'
  ) then raise exception 'Unsupported SBA dispatch event: %', p_event_type; end if;

  select decrypted_secret into v_secret from vault.decrypted_secrets
  where name='sba_cloudflare_dispatch_secret' limit 1;
  if coalesce(v_secret,'')='' then raise exception 'Missing sba_cloudflare_dispatch_secret in Supabase Vault'; end if;

  v_request_id := net.http_post(
    url := 'https://sba-cron-scheduler.shineybrainacademy.workers.dev/dispatch',
    headers := jsonb_build_object(
      'Authorization','Bearer '||v_secret,
      'Accept','application/json',
      'Content-Type','application/json',
      'User-Agent','SBA-Supabase-Dispatch-Proxy'
    ),
    body := jsonb_build_object(
      'event_type',p_event_type,
      'client_payload',coalesce(p_client_payload,'{}'::jsonb)
    ),
    timeout_milliseconds := 10000
  );
  return v_request_id;
end;
$$;

create or replace function public.dispatch_upstream_template_worker(p_template_id text, p_source text default 'job-queued')
returns bigint language plpgsql security definer set search_path to public, pg_temp
as $$
declare v_event_type text; v_request_id bigint;
begin
  v_event_type := case p_template_id when 'zach-d-films' then 'zach-3d-job' when 'stick-figure' then 'stick-figure-job' else null end;
  if v_event_type is null then raise exception 'Unsupported upstream template worker: %', p_template_id; end if;
  v_request_id := public.sba_dispatch_via_cloudflare(v_event_type,jsonb_build_object('template_id',p_template_id,'source',coalesce(p_source,'unknown')));
  insert into public.upstream_template_dispatch_attempts(template_id,event_type,source,request_id)
  values(p_template_id,v_event_type,coalesce(p_source,'unknown'),v_request_id);
  return v_request_id;
exception when others then
  insert into public.upstream_template_dispatch_attempts(template_id,event_type,source,error_message)
  values(p_template_id,coalesce(v_event_type,'unknown'),coalesce(p_source,'unknown'),left(sqlerrm,1000));
  return null;
end;
$$;

create or replace function public.motion_dispatch_renderer(p_source text default 'job-created')
returns bigint language plpgsql security definer set search_path to public, pg_temp
as $$
declare v_request_id bigint;
begin
  v_request_id:=public.sba_dispatch_via_cloudflare('motion-graphics-render',jsonb_build_object('source',coalesce(p_source,'unknown')));
  insert into public.motion_dispatch_attempts(source,request_id) values(coalesce(p_source,'unknown'),v_request_id);
  return v_request_id;
exception when others then
  insert into public.motion_dispatch_attempts(source,error_message) values(coalesce(p_source,'unknown'),left(sqlerrm,1000)); return null;
end;
$$;

create or replace function public.music_audio_production_dispatch(p_source text default 'job-created')
returns bigint language plpgsql security definer set search_path to public, pg_temp
as $$
declare v_request_id bigint;
begin
  v_request_id:=public.sba_dispatch_via_cloudflare('music-audio-production-job',jsonb_build_object('source',coalesce(p_source,'unknown')));
  insert into public.music_audio_dispatch_attempts(source,request_id) values(coalesce(p_source,'unknown'),v_request_id);
  return v_request_id;
exception when others then
  insert into public.music_audio_dispatch_attempts(source,error_message) values(coalesce(p_source,'unknown'),left(sqlerrm,1000)); return null;
end;
$$;

create or replace function public.music_render_dispatch_renderer(p_source text default 'job-created')
returns bigint language plpgsql security definer set search_path to public, pg_temp
as $$
declare v_request_id bigint;
begin
  v_request_id:=public.sba_dispatch_via_cloudflare('music-render-job',jsonb_build_object('source',coalesce(p_source,'unknown')));
  insert into public.music_render_dispatch_attempts(source,request_id) values(coalesce(p_source,'unknown'),v_request_id);
  return v_request_id;
exception when others then
  insert into public.music_render_dispatch_attempts(source,error_message) values(coalesce(p_source,'unknown'),left(sqlerrm,1000)); return null;
end;
$$;

create or replace function public.sba_dispatch_worker(p_engine text, p_event_type text, p_source text default 'job-created')
returns bigint language plpgsql security definer set search_path to public, pg_temp
as $$
declare v_request_id bigint;
begin
  if p_engine not in ('image-explainer-narration','image-explainer-render','cartoon','character-animation') then
    raise exception 'Unsupported worker engine: %',p_engine;
  end if;
  v_request_id:=public.sba_dispatch_via_cloudflare(p_event_type,jsonb_build_object('engine',p_engine,'source',coalesce(p_source,'unknown')));
  insert into public.sba_worker_dispatch_attempts(engine,event_type,source,request_id)
  values(p_engine,p_event_type,coalesce(p_source,'unknown'),v_request_id);
  return v_request_id;
exception when others then
  insert into public.sba_worker_dispatch_attempts(engine,event_type,source,error_message)
  values(p_engine,p_event_type,coalesce(p_source,'unknown'),left(sqlerrm,1000)); return null;
end;
$$;

create or replace function public.stickman_dispatch_renderer(p_source text default 'job-created')
returns bigint language plpgsql security definer set search_path to public, pg_temp
as $$
declare v_request_id bigint;
begin
  v_request_id:=public.sba_dispatch_via_cloudflare('stickman-job',jsonb_build_object('source',coalesce(p_source,'unknown')));
  insert into public.stickman_dispatch_attempts(source,request_id) values(coalesce(p_source,'unknown'),v_request_id);
  return v_request_id;
exception when others then
  insert into public.stickman_dispatch_attempts(source,error_message) values(coalesce(p_source,'unknown'),left(sqlerrm,1000)); return null;
end;
$$;

create or replace function public.tegaki_dispatch_renderer(p_source text default 'job-created')
returns bigint language plpgsql security definer set search_path to public, pg_temp
as $$
declare v_request_id bigint;
begin
  v_request_id:=public.sba_dispatch_via_cloudflare('tegaki-job',jsonb_build_object('source',coalesce(p_source,'unknown')));
  insert into public.tegaki_dispatch_attempts(source,request_id) values(coalesce(p_source,'unknown'),v_request_id);
  return v_request_id;
exception when others then
  insert into public.tegaki_dispatch_attempts(source,error_message) values(coalesce(p_source,'unknown'),left(sqlerrm,1000)); return null;
end;
$$;

create or replace function public.visual_learning_dispatch_renderer(p_source text default 'job-created')
returns bigint language plpgsql security definer set search_path to public, pg_temp
as $$
declare v_request_id bigint; v_attempt integer;
begin
  select coalesce(max(attempt),0)+1 into v_attempt from public.visual_learning_dispatch_attempts;
  v_request_id:=public.sba_dispatch_via_cloudflare('visual-learning-render',jsonb_build_object('source',coalesce(p_source,'unknown')));
  insert into public.visual_learning_dispatch_attempts(job_id,attempt,status,detail,request_id)
  values(null,v_attempt,'submitted',jsonb_build_object('source',coalesce(p_source,'unknown')),v_request_id);
  return v_request_id;
exception when others then
  insert into public.visual_learning_dispatch_attempts(job_id,attempt,status,detail,error_message)
  values(null,coalesce(v_attempt,1),'failed',jsonb_build_object('source',coalesce(p_source,'unknown')),left(sqlerrm,1000)); return null;
end;
$$;

create or replace function public.whiteboard_dispatch_renderer(p_source text default 'job-created')
returns bigint language plpgsql security definer set search_path to public, pg_temp
as $$
declare v_request_id bigint;
begin
  v_request_id:=public.sba_dispatch_via_cloudflare('whiteboard-job',jsonb_build_object('source',coalesce(p_source,'unknown')));
  insert into public.whiteboard_dispatch_attempts(source,request_id) values(coalesce(p_source,'unknown'),v_request_id);
  return v_request_id;
exception when others then
  insert into public.whiteboard_dispatch_attempts(source,error_message) values(coalesce(p_source,'unknown'),left(sqlerrm,1000)); return null;
end;
$$;
