import { createAdminClient } from '@/lib/supabase-admin';
import { createServerClient } from '@/lib/supabase-server';
import { subjectClassroomHref } from '@/lib/subjectClassrooms';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'JAMB Syllabus by Subject | Shiney Brain Academy',
  description:
    'Browse the JAMB syllabus subject by subject — topics, learning objectives, practice links and your mastery status for every topic.',
};

const statusLabel = { not_started: 'Not started', weak: 'Needs work', learning: 'Learning', mastered: 'Mastered' };
const statusClass = {
  not_started: 'bg-slate-100 text-slate-600',
  weak: 'bg-red-50 text-red-700',
  learning: 'bg-amber-50 text-amber-700',
  mastered: 'bg-green-50 text-green-700',
};

// Subject classroom links (community). Missing subjects simply link to the
// community directory instead of a broken page.

export default async function JambSyllabusPage({ searchParams }) {
  const requestedSubject = typeof searchParams?.subject === 'string' ? searchParams.subject : '';

  const supabaseAdmin = createAdminClient();
  const { data: curriculum } = await supabaseAdmin
    .from('curricula')
    .select('id,name,version,exam_type,status')
    .eq('exam_type', 'JAMB')
    .eq('status', 'active')
    .limit(1)
    .maybeSingle();

  if (!curriculum) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <p>The JAMB syllabus is not configured yet.</p>
      </main>
    );
  }

  // Every subject that has syllabus topics — not just Physics.
  const { data: allTopics } = await supabaseAdmin
    .from('curriculum_topics')
    .select('id,subject,title,order_index,code,syllabus_text,game_topic_id')
    .eq('curriculum_id', curriculum.id)
    .order('subject')
    .order('order_index', { ascending: true, nullsFirst: false });

  const topics = allTopics || [];
  const subjects = [...new Set(topics.map((t) => t.subject).filter(Boolean))];

  if (!subjects.length) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <p>No JAMB syllabus topics have been imported yet. An admin can import the official syllabus from Admin → Curriculum Sources.</p>
      </main>
    );
  }

  const subject = requestedSubject && subjects.includes(requestedSubject) ? requestedSubject : subjects[0];
  const syllabusTopics = topics.filter((t) => t.subject === subject);

  // Mastery comes from real practice attempts only — a topic with questions in
  // the bank is NOT marked complete until the student has actually practised it.
  const serverClient = createServerClient();
  const { data: { user } } = await serverClient.auth.getUser();
  const topicIds = syllabusTopics.map((t) => t.id);
  let masteryMap = {};
  if (user && topicIds.length) {
    const { data: masteryRows } = await serverClient
      .from('student_topic_mastery')
      .select('curriculum_topic_id,mastery_score,status,questions_attempted')
      .eq('user_id', user.id)
      .in('curriculum_topic_id', topicIds);
    masteryMap = Object.fromEntries((masteryRows || []).map((m) => [m.curriculum_topic_id, m]));
  }

  return (
    <main className="min-h-screen bg-slate-50 py-6 sm:py-10">
      <div className="mx-auto max-w-4xl px-4">
        <Link href="/jamb" className="text-sm font-bold text-blue-700">
          ← JAMB command centre
        </Link>
        <header className="mt-4 rounded-3xl bg-brand-blue p-6 text-white sm:p-8">
          <p className="text-xs font-black uppercase tracking-[.18em] text-blue-100">
            SHINEY BRAIN ACADEMY • JAMB 2027
          </p>
          <h1 className="mt-2 text-3xl font-black sm:text-4xl">{subject} syllabus</h1>
          <p className="mt-3 max-w-2xl text-sm text-blue-100">
            {curriculum.name}
            {curriculum.version ? ` · Version ${curriculum.version}` : ''}. Browse the topic breakdowns, then practise
            any topic straight from the syllabus.
          </p>
          <div className="mt-5 flex flex-wrap gap-3 text-sm">
            <span className="rounded-full bg-white/15 px-3 py-1.5">{syllabusTopics.length} topics listed</span>
            <span className="rounded-full bg-white/15 px-3 py-1.5">Subtopics + objectives</span>
            <Link href={`/community`} className="rounded-full bg-brand-yellow px-3 py-1.5 font-bold text-brand-dark">
              Subject classrooms →
            </Link>
          </div>
        </header>

        {/* Subject selector — Science, Arts and every other subject */}
        <nav className="mt-5 flex gap-2 overflow-x-auto pb-1" aria-label="Syllabus subjects">
          {subjects.map((name) => (
            <Link
              key={name}
              href={`/jamb/syllabus?subject=${encodeURIComponent(name)}`}
              className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-extrabold ${
                name === subject ? 'bg-brand-blue text-white' : 'border border-slate-200 bg-white text-slate-700'
              }`}
            >
              {name}
            </Link>
          ))}
        </nav>

        <section className="mt-5 space-y-3">
          {syllabusTopics.map((topic, index) => {
            const mastery = masteryMap[topic.id];
            return (
              <details key={topic.id} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <summary className="flex cursor-pointer list-none items-center gap-3 p-4 sm:p-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-sm font-black text-blue-800">
                    {topic.order_index || index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold text-slate-900">{topic.title}</span>
                    <span className="mt-1 block text-xs text-slate-500">
                      {mastery
                        ? `${statusLabel[mastery.status] || 'Not started'} · ${mastery.questions_attempted} questions attempted · ${mastery.mastery_score}% mastery`
                        : user
                          ? 'Not started — open to view objectives and practise'
                          : 'Open to view subtopics and learning objectives'}
                    </span>
                  </span>
                  {mastery && (
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${statusClass[mastery.status]}`}>
                      {statusLabel[mastery.status]}
                    </span>
                  )}
                  <span className="text-xl text-slate-500 group-open:rotate-45">＋</span>
                </summary>
                <div className="border-t border-slate-100 px-4 py-4 sm:px-5">
                  {topic.syllabus_text ? (
                    <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-7 text-slate-700">
                      {topic.syllabus_text}
                    </pre>
                  ) : (
                    <p className="text-sm text-slate-500">Detailed syllabus text has not been added for this topic.</p>
                  )}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link
                      href={`/jamb/practice?curriculumTopicId=${topic.id}`}
                      className="rounded-xl bg-brand-yellow px-4 py-2 text-xs font-extrabold text-brand-dark"
                    >
                      📝 Practise this topic
                    </Link>
                    {topic.game_topic_id && (
                      <Link
                        href={`/mission/${topic.game_topic_id}`}
                        className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-extrabold text-brand-blue"
                      >
                        🎓 Study lesson
                      </Link>
                    )}
                    <Link
                      href={subjectClassroomHref(subject)}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-extrabold text-brand-blue"
                    >
                      💬 Ask in the classroom
                    </Link>
                  </div>
                </div>
              </details>
            );
          })}
        </section>

        <footer className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          <strong>How completion works:</strong> a topic is only marked as mastered when you have actually answered its
          questions correctly in practice — having questions in the bank does not complete a topic for you. Keep
          practising from the links above and your mastery updates automatically.
        </footer>
      </div>
    </main>
  );
}
