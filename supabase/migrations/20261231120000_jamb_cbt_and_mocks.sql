-- 20261231120000_jamb_cbt_and_mocks.sql
--
-- JAMB 2027 CBT + mock exam support.
--
-- Everything in this file is idempotent and non-destructive:
--   * tables use "create table if not exists"
--   * columns use "add column if not exists"
--   * policies are dropped before being recreated
--   * no existing student records, attempts or questions are touched
--
-- Apply with the Supabase SQL editor or `supabase db push`.
-- The CBT/mock code has been written to keep working BEFORE this file is
-- applied (preset mocks run without the table; attempts save without the new
-- columns), and to use the new structures automatically once it is applied.

-- =============================================================================
-- 1. Mock exam definitions
-- =============================================================================
-- Admin-created mock exams. A mock is an exam definition: a subject
-- combination plus optional duration. Questions are drawn live from
-- past_questions at sitting time (like the real UTME), NOT copied, so the
-- bank stays the single source of truth and no question content is
-- duplicated into a second table.

create table if not exists public.jamb_mock_exams (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 60),
  name text not null check (char_length(name) between 3 and 120),
  description text check (description is null or char_length(description) <= 500),
  subjects text[] not null default '{}'::text check (cardinality(subjects) between 2 and 4),
  duration_minutes integer check (duration_minutes is null or duration_minutes between 5 and 300),
  is_published boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_jamb_mock_exams_published
  on public.jamb_mock_exams (is_published, created_at desc);

alter table public.jamb_mock_exams enable row level security;

drop policy if exists "Published mocks are readable by students" on public.jamb_mock_exams;
create policy "Published mocks are readable by students"
  on public.jamb_mock_exams for select
  to authenticated
  using (is_published = true or public.is_admin());

drop policy if exists "Admins manage JAMB mock exams" on public.jamb_mock_exams;
create policy "Admins manage JAMB mock exams"
  on public.jamb_mock_exams for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Seed three official mocks so the "Official SBA mocks" section is alive on
-- day one. Admins can edit, unpublish or delete these like any other mock.
insert into public.jamb_mock_exams (slug, name, description, subjects, duration_minutes, is_published) values
  ('sba-mock-1-science', 'SBA Mock 1 — Science',
   'Full UTME-structure mock for science candidates. English, Biology, Chemistry, Physics.',
   array['English', 'Biology', 'Chemistry', 'Physics'], 120, true),
  ('sba-mock-1-arts', 'SBA Mock 1 — Arts',
   'Full UTME-structure mock for arts candidates. English, Literature in English, Government, CRS.',
   array['English', 'Literature in English', 'Government', 'CRS'], 120, true),
  ('sba-mock-1-social', 'SBA Mock 1 — Social Science',
   'Full UTME-structure mock for social science candidates. English, Government, Economics, CRS.',
   array['English', 'Government', 'Economics', 'CRS'], 120, true)
on conflict (slug) do nothing;

-- =============================================================================
-- 2. Richer exam attempts
-- =============================================================================
-- Per-subject score breakdown and actual time taken for CBT/mock sittings.
-- Both nullable: existing rows keep their meaning, and the app inserts them
-- only for full CBT/mock exams (regular 10-question practice is unchanged).

alter table public.jamb_practice_attempts
  add column if not exists subject_scores jsonb,
  add column if not exists time_taken_seconds integer;

-- =============================================================================
-- 3. RLS security fixes found during the JAMB 2027 audit
-- =============================================================================

-- 3a. theory_questions: the previous "admins can manage" policy only checked
-- "auth.uid() is not null", which let ANY authenticated student modify every
-- theory question (including marking points and model answers). Replace it
-- with a real admin check.
drop policy if exists "Authenticated admins can manage theory questions" on public.theory_questions;
create policy "Admins manage theory questions"
  on public.theory_questions for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 3b. student_topic_mastery: students could previously UPDATE their own
-- mastery rows directly through the client API (inflating mastery_score /
-- questions_correct). All legitimate writes already go through the
-- SECURITY DEFINER RPCs (record_jamb_practice_mastery,
-- record_manual_quiz_attempt_mastery) which are unaffected by RLS, so the
-- direct self-update policy is removed.
drop policy if exists "Students update own topic mastery" on public.student_topic_mastery;

-- =============================================================================
-- 4. Arts and social science subject classrooms
-- =============================================================================
-- The community seed only created classrooms for Mathematics, English,
-- Physics, Chemistry and Biology. Arts students (Literature, Government,
-- CRS, IRS, Economics) had no classroom. Same structure as the existing
-- subject communities: announcements + general + questions + materials + live.

insert into public.communities (slug, name, description, emoji, kind, join_policy, auto_join_new_students) values
  ('literature-in-english', 'Literature in English', 'Poetry, prose, drama, figures of speech and prescribed texts.', '🎭', 'subject', 'open', false),
  ('government', 'Government', 'Constitutions, political concepts, institutions and current affairs.', '🏛️', 'subject', 'open', false),
  ('crs', 'CRS', 'Christian Religious Studies: themes, bible passages and past-question drills.', '✝️', 'subject', 'open', false),
  ('irs', 'IRS', 'Islamic Religious Studies: themes, Quranic references and past-question drills.', '🕌', 'subject', 'open', false),
  ('economics', 'Economics', 'Demand and supply, markets, national income and economic tools.', '📈', 'subject', 'open', false)
on conflict (slug) do nothing;

insert into public.community_channels (community_id, slug, name, description, kind, position)
select c.id, v.slug, v.name, v.description, v.kind, v.position
from public.communities c
join (values
  ('literature-in-english', 'announcements', 'Announcements', 'Literature announcements from tutors.', 'announcements', 0),
  ('literature-in-english', 'general', 'General', 'General literature discussion.', 'text', 1),
  ('literature-in-english', 'questions', 'Questions', 'Ask literature questions and get explanations.', 'text', 2),
  ('literature-in-english', 'materials', 'Materials', 'Share notes, text summaries and essay samples.', 'text', 3),
  ('literature-in-english', 'live', 'Live Sessions', 'Chat during live literature lessons.', 'live', 4),
  ('government', 'announcements', 'Announcements', 'Government announcements from tutors.', 'announcements', 0),
  ('government', 'general', 'General', 'General government discussion.', 'text', 1),
  ('government', 'questions', 'Questions', 'Ask government questions and get explanations.', 'text', 2),
  ('government', 'materials', 'Materials', 'Share notes, timelines and key definitions.', 'text', 3),
  ('government', 'live', 'Live Sessions', 'Chat during live government lessons.', 'live', 4),
  ('crs', 'announcements', 'Announcements', 'CRS announcements from tutors.', 'announcements', 0),
  ('crs', 'general', 'General', 'General CRS discussion.', 'text', 1),
  ('crs', 'questions', 'Questions', 'Ask CRS questions and get explanations.', 'text', 2),
  ('crs', 'materials', 'Materials', 'Share notes, theme summaries and revision sheets.', 'text', 3),
  ('crs', 'live', 'Live Sessions', 'Chat during live CRS lessons.', 'live', 4),
  ('irs', 'announcements', 'Announcements', 'IRS announcements from tutors.', 'announcements', 0),
  ('irs', 'general', 'General', 'General IRS discussion.', 'text', 1),
  ('irs', 'questions', 'Questions', 'Ask IRS questions and get explanations.', 'text', 2),
  ('irs', 'materials', 'Materials', 'Share notes, theme summaries and revision sheets.', 'text', 3),
  ('irs', 'live', 'Live Sessions', 'Chat during live IRS lessons.', 'live', 4),
  ('economics', 'announcements', 'Announcements', 'Economics announcements from tutors.', 'announcements', 0),
  ('economics', 'general', 'General', 'General economics discussion.', 'text', 1),
  ('economics', 'questions', 'Questions', 'Ask economics questions and get explanations.', 'text', 2),
  ('economics', 'materials', 'Materials', 'Share notes, graphs and calculation examples.', 'text', 3),
  ('economics', 'live', 'Live Sessions', 'Chat during live economics lessons.', 'live', 4)
) as v(community_slug, slug, name, description, kind, position) on v.community_slug = c.slug
where not exists (
  select 1 from public.community_channels ch
  where ch.community_id = c.id and ch.slug = v.slug
);

-- Refresh the PostgREST schema cache so the new table/columns are visible
-- immediately without a service restart.
notify pgrst, 'reload schema';
