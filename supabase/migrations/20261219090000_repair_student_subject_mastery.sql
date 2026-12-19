-- Repair the live JAMB mastery schema and keep subject-level summaries in sync.
-- The original student mastery migration defined this table, but the live
-- project does not currently contain it. CREATE IF NOT EXISTS makes this safe
-- for databases where the table was already created.

create table if not exists public.student_subject_mastery (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  curriculum_id uuid not null references public.curricula(id) on delete cascade,
  subject text not null,
  topics_total integer not null default 0,
  topics_started integer not null default 0,
  topics_mastered integer not null default 0,
  mastery_percent integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint student_subject_mastery_user_curriculum_subject_key
    unique (user_id, curriculum_id, subject),
  constraint student_subject_mastery_counts_check
    check (
      topics_total >= 0
      and topics_started >= 0
      and topics_mastered >= 0
      and topics_started <= topics_total
      and topics_mastered <= topics_started
      and mastery_percent between 0 and 100
    )
);

create index if not exists idx_student_subject_mastery_user_curriculum
  on public.student_subject_mastery (user_id, curriculum_id);

alter table public.student_subject_mastery enable row level security;

drop policy if exists "Students read own subject mastery"
  on public.student_subject_mastery;

create policy "Students read own subject mastery"
  on public.student_subject_mastery
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

grant select on public.student_subject_mastery to authenticated;
grant all on public.student_subject_mastery to service_role;

-- This function is an internal aggregate refresh. It intentionally has no
-- user-supplied student ID authorization surface, so only trusted callers
-- (including record_jamb_practice_mastery's SECURITY DEFINER owner) may run it.
create or replace function public.refresh_student_curriculum_mastery(
  p_user_id uuid,
  p_curriculum_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null or p_curriculum_id is null then
    raise exception 'Student and curriculum are required';
  end if;

  insert into public.student_topic_mastery (user_id, curriculum_topic_id)
  select p_user_id, ct.id
  from public.curriculum_topics ct
  where ct.curriculum_id = p_curriculum_id
  on conflict (user_id, curriculum_topic_id) do nothing;

  -- A topic is not declared mastered from a tiny sample. Five attempts are
  -- required, in addition to at least 80% accuracy.
  update public.student_topic_mastery stm
  set status = case
      when stm.questions_attempted >= 5 and stm.mastery_score >= 80 then 'mastered'
      when stm.questions_attempted > 0 and stm.mastery_score >= 60 then 'learning'
      when stm.questions_attempted > 0 then 'weak'
      else 'not_started'
    end,
    updated_at = now()
  from public.curriculum_topics ct
  where stm.curriculum_topic_id = ct.id
    and stm.user_id = p_user_id
    and ct.curriculum_id = p_curriculum_id;

  insert into public.student_subject_mastery (
    user_id,
    curriculum_id,
    subject,
    topics_total,
    topics_started,
    topics_mastered,
    mastery_percent
  )
  select
    p_user_id,
    p_curriculum_id,
    ct.subject,
    count(*)::integer,
    count(*) filter (where coalesce(stm.questions_attempted, 0) > 0)::integer,
    count(*) filter (where stm.status = 'mastered')::integer,
    coalesce(round(avg(coalesce(stm.mastery_score, 0)))::integer, 0)
  from public.curriculum_topics ct
  left join public.student_topic_mastery stm
    on stm.curriculum_topic_id = ct.id
   and stm.user_id = p_user_id
  where ct.curriculum_id = p_curriculum_id
  group by ct.subject
  on conflict (user_id, curriculum_id, subject)
  do update set
    topics_total = excluded.topics_total,
    topics_started = excluded.topics_started,
    topics_mastered = excluded.topics_mastered,
    mastery_percent = excluded.mastery_percent,
    updated_at = now();

  insert into public.student_progress_summary (
    user_id,
    curriculum_id,
    topics_total,
    topics_started,
    topics_mastered,
    mastery_percent
  )
  select
    p_user_id,
    p_curriculum_id,
    count(*)::integer,
    count(*) filter (where coalesce(stm.questions_attempted, 0) > 0)::integer,
    count(*) filter (where stm.status = 'mastered')::integer,
    coalesce(round(avg(coalesce(stm.mastery_score, 0)))::integer, 0)
  from public.curriculum_topics ct
  left join public.student_topic_mastery stm
    on stm.curriculum_topic_id = ct.id
   and stm.user_id = p_user_id
  where ct.curriculum_id = p_curriculum_id
  on conflict (user_id, curriculum_id)
  do update set
    topics_total = excluded.topics_total,
    topics_started = excluded.topics_started,
    topics_mastered = excluded.topics_mastered,
    mastery_percent = excluded.mastery_percent,
    updated_at = now();
end;
$$;

revoke all on function public.refresh_student_curriculum_mastery(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.refresh_student_curriculum_mastery(uuid, uuid)
  to service_role;
