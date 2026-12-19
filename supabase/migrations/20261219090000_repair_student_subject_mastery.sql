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

  -- A topic is not declared mastered or weak from a tiny sample.
  -- Five attempts are required before making either diagnosis.
  update public.student_topic_mastery stm
  set status = case
      when stm.questions_attempted >= 5 and stm.mastery_score >= 80 then 'mastered'
      when stm.questions_attempted >= 5 and stm.mastery_score < 60 then 'weak'
      when stm.questions_attempted > 0 then 'learning'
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


-- Manual quizzes now support syllabus metadata so their results can feed the
-- same topic mastery record as JAMB past-question practice.
alter table public.quiz_questions
  add column if not exists subject text,
  add column if not exists topic text,
  add column if not exists difficulty smallint;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.quiz_questions'::regclass
      and conname = 'quiz_questions_difficulty_range_check'
  ) then
    alter table public.quiz_questions
      add constraint quiz_questions_difficulty_range_check
      check (difficulty is null or difficulty between 1 and 5);
  end if;
end;
$$;

create index if not exists idx_quiz_questions_subject_topic
  on public.quiz_questions (lower(btrim(subject)), lower(btrim(topic)))
  where subject is not null and topic is not null;

-- Completed manual quiz attempts contribute to the same JAMB topic mastery
-- system, but only when the question carries an explicit subject + topic that
-- exactly matches the active curriculum. Untagged questions remain usable and
-- do not create misleading mastery data.
create or replace function public.record_manual_quiz_attempt_mastery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_curriculum_id uuid;
  v_topic_id uuid;
  v_answer text;
  v_correct_answer text;
  v_is_correct boolean;
  v_question record;
begin
  if new.completed_at is null or coalesce(new.status, 'completed') <> 'completed' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.completed_at is not null then
      return new;
    end if;
  end if;

  -- Attempts are student-owned. Do not let an elevated or unrelated caller
  -- write mastery for another student through this trigger.
  if auth.uid() is null or auth.uid() <> new.student_id then
    return new;
  end if;

  select set_target.curriculum_id
    into v_curriculum_id
  from (
    select target.curriculum_id
    from public.student_exam_targets target
    where target.user_id = new.student_id
      and upper(target.exam_type) = 'JAMB'
      and target.status = 'active'
      and target.curriculum_id is not null
    order by target.exam_year desc nulls last, target.updated_at desc
    limit 1
  ) set_target;

  if v_curriculum_id is null then
    return new;
  end if;

  for v_question in
    select qq.id, qq.subject, qq.topic, qq.correct_answer
    from public.quiz_questions qq
    where qq.quiz_id = new.quiz_id
      and qq.subject is not null and btrim(qq.subject) <> ''
      and qq.topic is not null and btrim(qq.topic) <> ''
      and qq.correct_answer is not null and btrim(qq.correct_answer) <> ''
  loop
    select ct.id
      into v_topic_id
    from public.curriculum_topics ct
    where ct.curriculum_id = v_curriculum_id
      and lower(btrim(ct.subject)) = lower(btrim(v_question.subject))
      and lower(btrim(ct.title)) = lower(btrim(v_question.topic))
    order by ct.order_index nulls last, ct.id
    limit 1;

    if v_topic_id is null then
      continue;
    end if;

    v_answer := lower(btrim(coalesce(new.answers ->> v_question.id::text, '')));
    v_correct_answer := lower(btrim(v_question.correct_answer));
    v_is_correct := v_answer <> '' and v_answer = v_correct_answer;

    insert into public.student_topic_mastery as existing (
      user_id, curriculum_topic_id, questions_attempted, questions_correct,
      accuracy, mastery_score, status, last_practiced_at, updated_at
    )
    values (
      new.student_id, v_topic_id, 1,
      case when v_is_correct then 1 else 0 end,
      case when v_is_correct then 100 else 0 end,
      case when v_is_correct then 100 else 0 end,
      case when v_is_correct then 'learning' else 'weak' end,
      coalesce(new.completed_at, now()), now()
    )
    on conflict (user_id, curriculum_topic_id)
    do update set
      questions_attempted = existing.questions_attempted + 1,
      questions_correct = existing.questions_correct
        + case when v_is_correct then 1 else 0 end,
      accuracy = round((
        (existing.questions_correct
          + case when v_is_correct then 1 else 0 end)::numeric
        / (existing.questions_attempted + 1)::numeric
      ) * 100, 2),
      mastery_score = round((
        (existing.questions_correct
          + case when v_is_correct then 1 else 0 end)::numeric
        / (existing.questions_attempted + 1)::numeric
      ) * 100)::integer,
      last_practiced_at = greatest(
        coalesce(existing.last_practiced_at, '-infinity'::timestamptz),
        coalesce(new.completed_at, now())
      ),
      updated_at = now();
  end loop;

  perform public.refresh_student_curriculum_mastery(new.student_id, v_curriculum_id);
  return new;
end;
$$;

drop trigger if exists trg_record_manual_quiz_attempt_mastery
  on public.quiz_attempts;

create trigger trg_record_manual_quiz_attempt_mastery
after insert or update of completed_at, status
on public.quiz_attempts
for each row
execute function public.record_manual_quiz_attempt_mastery();

revoke all on function public.record_manual_quiz_attempt_mastery()
  from public, anon, authenticated;


-- Populate subject summaries for students who already have mastery history.
do $$
declare
  v_row record;
begin
  for v_row in
    select distinct stm.user_id, ct.curriculum_id
    from public.student_topic_mastery stm
    join public.curriculum_topics ct on ct.id = stm.curriculum_topic_id
    union
    select target.user_id, target.curriculum_id
    from public.student_exam_targets target
    where target.status = 'active'
      and target.curriculum_id is not null
  loop
    perform public.refresh_student_curriculum_mastery(
      v_row.user_id,
      v_row.curriculum_id
    );
  end loop;
end;
$$;


-- Random JAMB practice selection must draw from the whole eligible bank, not
-- only the first 300/500 rows returned by the client-side query.
create or replace function public.get_random_jamb_practice_questions(
  p_subject text default null,
  p_topic text default null,
  p_curriculum_topic_id uuid default null,
  p_limit integer default 10
)
returns table (
  id uuid,
  subject text,
  topic text,
  year integer,
  question text,
  option_a text,
  option_b text,
  option_c text,
  option_d text,
  correct_answer text,
  explanation text
)
language sql
volatile
security invoker
set search_path = public
as $$
  select
    pq.id,
    pq.subject,
    pq.topic,
    pq.year,
    pq.question,
    pq.option_a,
    pq.option_b,
    pq.option_c,
    pq.option_d,
    pq.correct_answer,
    pq.explanation
  from public.past_questions pq
  where upper(pq.exam_type) = 'JAMB'
    and (
      p_subject is null
      or lower(btrim(pq.subject)) = lower(btrim(p_subject))
    )
    and (
      p_topic is null
      or lower(btrim(pq.topic)) = lower(btrim(p_topic))
    )
    and (
      p_curriculum_topic_id is null
      or pq.curriculum_topic_id = p_curriculum_topic_id
    )
  order by random()
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

revoke all on function public.get_random_jamb_practice_questions(text, text, uuid, integer)
  from public, anon;
grant execute on function public.get_random_jamb_practice_questions(text, text, uuid, integer)
  to authenticated;


-- Admin intervention queue: keep a durable record of human follow-up actions
-- without turning notification delivery into a false claim that a student was helped.
create table if not exists public.student_intervention_logs (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  signal_key text not null,
  signal_type text not null,
  status text not null default 'open'
    check (status in ('open', 'contacted', 'resolved', 'dismissed')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  contacted_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, signal_key)
);

create index if not exists idx_student_intervention_logs_status_updated
  on public.student_intervention_logs (status, updated_at desc);

alter table public.student_intervention_logs enable row level security;

drop policy if exists "Admins manage student intervention logs"
  on public.student_intervention_logs;

create policy "Admins manage student intervention logs"
  on public.student_intervention_logs
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.student_intervention_logs to authenticated;
grant all on public.student_intervention_logs to service_role;


-- NotificationBell subscribes to Postgres changes. The table was not in the
-- live supabase_realtime publication, so the client subscription alone could
-- never receive insert/update events.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'student_notifications'
     ) then
    alter publication supabase_realtime add table public.student_notifications;
  end if;
end;
$$;


-- Make the new RPCs and table columns visible to PostgREST immediately.
notify pgrst, 'reload schema';
