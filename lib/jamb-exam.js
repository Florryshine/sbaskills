// JAMB UTME exam structure, subject catalog and CBT scoring helpers.
//
// Pure functions only — no React, no Supabase imports — so this module can be
// unit-tested with `node --test` (see tests/jamb-cbt.test.mjs) and reused by
// the CBT practice runner, the mock exam runner and the admin mock builder.
//
// Structure facts (JAMB UTME):
//   - Use of English: 60 questions (compulsory for every candidate)
//   - Three other subjects: 40 questions each
//   - Total: 180 questions in 2 hours (40 seconds per question)
//
// Bank honesty rule: the question bank (past_questions) may hold fewer
// questions than a quota requires (e.g. English is not yet populated). The
// exam planner reports the shortfall instead of inventing questions, and the
// UI lets students start with what exists.

export const UTME_ENGLISH_QUESTIONS = 60;
export const UTME_SUBJECT_QUESTIONS = 40;
export const UTME_TOTAL_QUESTIONS = 180;
export const UTME_DURATION_SECONDS = 120 * 60;
export const SECONDS_PER_QUESTION = UTME_DURATION_SECONDS / UTME_TOTAL_QUESTIONS; // 40

// The RPC get_random_jamb_practice_questions caps any single call at 50 rows.
export const QUESTION_FETCH_BATCH_SIZE = 50;

const normalize = (value) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// Canonical JAMB subject catalog.
// `name` is the canonical display name; `aliases` covers spellings found in
// the question bank, onboarding profiles and common student phrasing.
// `stream` is used to group presets (science / arts / social science) without
// forcing every student into one of them.
export const JAMB_SUBJECTS = [
  { name: 'English', aliases: ['use of english', 'english language', 'eng'], stream: 'general', compulsory: true },
  { name: 'Mathematics', aliases: ['maths', 'math', 'general mathematics'], stream: 'science' },
  { name: 'Biology', aliases: [], stream: 'science' },
  { name: 'Chemistry', aliases: [], stream: 'science' },
  { name: 'Physics', aliases: [], stream: 'science' },
  { name: 'Further Mathematics', aliases: ['further maths'], stream: 'science' },
  { name: 'Agricultural Science', aliases: ['agric science', 'agric'], stream: 'science' },
  { name: 'Computer Studies', aliases: ['computer science', 'ict', 'computing'], stream: 'science' },
  { name: 'Literature in English', aliases: ['literature', 'lit-in-english', 'literature-in-english'], stream: 'arts' },
  { name: 'Government', aliases: ['govt'], stream: 'arts' },
  { name: 'CRS', aliases: ['christian religious studies', 'christian religious knowledge', 'c.r.s', 'crk'], stream: 'arts' },
  { name: 'IRS', aliases: ['islamic studies', 'islamic religious studies', 'i.r.s', 'irk'], stream: 'arts' },
  { name: 'History', aliases: [], stream: 'arts' },
  { name: 'Economics', aliases: ['econs'], stream: 'social' },
  { name: 'Commerce', aliases: [], stream: 'social' },
  { name: 'Accounting', aliases: ['financial accounting', 'principles of accounts'], stream: 'social' },
  { name: 'Geography', aliases: [], stream: 'social' },
];

// Fast lookup including aliases.
const ALIAS_INDEX = new Map();
for (const subject of JAMB_SUBJECTS) {
  ALIAS_INDEX.set(normalize(subject.name), subject);
  for (const alias of subject.aliases) ALIAS_INDEX.set(normalize(alias), subject);
}

// Map any subject spelling to the canonical catalog entry.
// Unknown subjects are returned as-is (trimmed) so custom/extra bank subjects
// still work; callers decide how to display them.
export function resolveSubject(input) {
  if (!input) return null;
  const key = normalize(input);
  if (!key) return null;
  return ALIAS_INDEX.get(key) || { name: String(input).trim(), aliases: [], stream: 'other', compulsory: false };
}

export function isEnglish(input) {
  const resolved = resolveSubject(input);
  return Boolean(resolved?.compulsory);
}

// UTME quota for a subject: 60 for English, 40 for everything else.
export function subjectQuota(subject) {
  return isEnglish(subject) ? UTME_ENGLISH_QUESTIONS : UTME_SUBJECT_QUESTIONS;
}

// Preset subject combinations. Every preset keeps English first, matching the
// real UTME paper order. Presets are templates — the actual questions are
// drawn live from the bank for each sitting, like the real exam.
export const PRESET_COMBINATIONS = [
  {
    key: 'science-bio-chem-phy',
    label: 'Science — Biology, Chemistry, Physics',
    stream: 'science',
    subjects: ['English', 'Biology', 'Chemistry', 'Physics'],
    description: 'The classic science combination for Medicine, Pharmacy, Nursing, and most pure/applied science courses.',
  },
  {
    key: 'science-math-chem-phy',
    label: 'Science — Maths, Chemistry, Physics',
    stream: 'science',
    subjects: ['English', 'Mathematics', 'Chemistry', 'Physics'],
    description: 'For Engineering, Computer Science, and physical science courses.',
  },
  {
    key: 'science-math-phy-bio',
    label: 'Science — Maths, Physics, Biology',
    stream: 'science',
    subjects: ['English', 'Mathematics', 'Physics', 'Biology'],
    description: 'Common combination for architecture, surveying and mixed science courses.',
  },
  {
    key: 'arts-lit-gov-crs',
    label: 'Arts — Literature, Government, CRS',
    stream: 'arts',
    subjects: ['English', 'Literature in English', 'Government', 'CRS'],
    description: 'For Law, Mass Communication, and most arts and humanities courses.',
  },
  {
    key: 'arts-lit-gov-irs',
    label: 'Arts — Literature, Government, IRS',
    stream: 'arts',
    subjects: ['English', 'Literature in English', 'Government', 'IRS'],
    description: 'Arts combination with Islamic Religious Studies.',
  },
  {
    key: 'arts-lit-gov-hist',
    label: 'Arts — Literature, Government, History',
    stream: 'arts',
    subjects: ['English', 'Literature in English', 'Government', 'History'],
    description: 'Arts combination with History for classics and international studies.',
  },
  {
    key: 'social-gov-econs-crs',
    label: 'Social Science — Government, Economics, CRS',
    stream: 'social',
    subjects: ['English', 'Government', 'Economics', 'CRS'],
    description: 'For Public Administration, Political Science, and related courses.',
  },
  {
    key: 'social-econs-gov-geog',
    label: 'Social Science — Economics, Government, Geography',
    stream: 'social',
    subjects: ['English', 'Economics', 'Government', 'Geography'],
    description: 'For Economics, Geography, and social science courses.',
  },
  {
    key: 'social-econs-comm-account',
    label: 'Commercial — Economics, Commerce, Accounting',
    stream: 'social',
    subjects: ['English', 'Economics', 'Commerce', 'Accounting'],
    description: 'For Business Administration, Accounting, Banking and Finance.',
  },
];

export function getPreset(key) {
  return PRESET_COMBINATIONS.find((preset) => preset.key === key) || null;
}

// Combination rules:
//   - English is required (it is compulsory in the real UTME)
//   - no duplicate subjects
//   - between 2 and 4 subjects (the bank may not support a full 4 yet; two
//     subjects is the minimum that still behaves like an exam)
export function validateCombination(subjects) {
  const list = (subjects || []).map((s) => String(s || '').trim()).filter(Boolean);
  const issues = [];
  if (!list.length) {
    return { ok: false, issues: ['Choose at least two subjects.'] };
  }
  const seen = new Set();
  const duplicates = [];
  for (const name of list) {
    const key = normalize(resolveSubject(name)?.name || name);
    if (seen.has(key)) duplicates.push(name);
    seen.add(key);
  }
  if (duplicates.length) issues.push('Each subject can only appear once.');
  const hasEnglish = list.some((name) => isEnglish(name));
  if (!hasEnglish) issues.push('English is compulsory in JAMB UTME — add it to your combination.');
  if (list.length < 2) issues.push('Choose at least two subjects.');
  if (list.length > 4) issues.push('JAMB UTME allows at most four subjects (English + three others).');
  return { ok: issues.length === 0, issues };
}

// Map canonical/preset subject names onto the subject names actually stored
// in the question bank (e.g. preset "Christian Religious Studies" ↔ bank
// "CRS"). Unmapped subjects are kept so the caller can report them as empty.
export function mapSubjectsToBank(canonicalSubjects, bankSubjects) {
  const bankIndex = new Map();
  for (const bankName of bankSubjects || []) {
    const resolved = resolveSubject(bankName);
    const canonicalKey = normalize(resolved?.name || bankName);
    if (!bankIndex.has(canonicalKey)) bankIndex.set(canonicalKey, String(bankName).trim());
  }
  return (canonicalSubjects || []).map((name) => {
    const canonicalKey = normalize(resolveSubject(name)?.name || name);
    return bankIndex.get(canonicalKey) || String(name).trim();
  });
}

// Build the exam plan: one section per subject with its UTME quota, how many
// questions the bank actually holds, and how many will be included.
// bankCounts: { '<bank subject name>': number }
export function buildExamPlan(subjects, bankCounts) {
  const counts = bankCounts || {};
  const sections = (subjects || []).map((subject) => {
    const quota = subjectQuota(subject);
    const available = Math.max(0, Number(counts[subject]) || 0);
    const included = Math.min(quota, available);
    return {
      subject: String(subject),
      quota,
      available,
      included,
      shortfall: Math.max(0, quota - available),
    };
  });

  const totalQuestions = sections.reduce((sum, section) => sum + section.included, 0);
  const fullStructure =
    sections.length === 4 &&
    sections.every((section) => section.included === section.quota) &&
    isEnglish(sections[0]?.subject);

  const emptySections = sections.filter((section) => section.included === 0);
  const shortfalls = sections.filter((section) => section.shortfall > 0);

  return {
    sections,
    totalQuestions,
    fullStructure,
    emptySections,
    shortfalls,
    canStart: totalQuestions > 0,
    warnings: buildWarnings(sections, totalQuestions),
  };
}

function buildWarnings(sections, totalQuestions) {
  const warnings = [];
  for (const section of sections) {
    if (section.included === 0) {
      warnings.push(
        `No ${section.subject} questions are in the bank yet — this section will be skipped (nothing was invented).`
      );
    } else if (section.shortfall > 0) {
      warnings.push(
        `${section.subject}: ${section.included} of ${section.quota} questions available — the section is shortened, not padded.`
      );
    }
  }
  if (totalQuestions < UTME_TOTAL_QUESTIONS) {
    warnings.push(
      `This sitting has ${totalQuestions} of the official ${UTME_TOTAL_QUESTIONS} UTME questions. Time is scaled to 40 seconds per question, exactly like the real exam.`
    );
  }
  return warnings;
}

// Duration: 40 seconds per included question, capped at the official 2 hours.
// A full 180-question exam gets exactly 120 minutes.
export function examDurationSeconds(totalQuestions) {
  if (!totalQuestions || totalQuestions <= 0) return 0;
  return Math.min(UTME_DURATION_SECONDS, Math.round(totalQuestions * SECONDS_PER_QUESTION));
}

export function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

// Grade a submitted exam.
// questions: [{ id, subject, topic, correct_answer, ... }]
// answers: { [questionId]: 'a' | 'b' | 'c' | 'd' }
export function computeExamResults(questions, answers) {
  const byId = new Map((questions || []).map((q) => [q.id, q]));
  const given = answers || {};

  let correct = 0;
  let answered = 0;
  const bySubject = new Map();
  const wrongTopicCounts = new Map();

  for (const question of questions || []) {
    const subjectKey = question.subject || 'General';
    const section = bySubject.get(subjectKey) || { subject: subjectKey, correct: 0, total: 0, answered: 0 };
    section.total++;

    const choice = String(given[question.id] || '').trim().toLowerCase();
    const correctLetter = String(question.correct_answer || '').trim().toLowerCase();
    if (choice) {
      answered++;
      section.answered++;
    }
    if (choice && correctLetter && choice === correctLetter) {
      correct++;
      section.correct++;
    } else if (question.topic) {
      wrongTopicCounts.set(question.topic, (wrongTopicCounts.get(question.topic) || 0) + 1);
    }
    bySubject.set(subjectKey, section);
  }

  const total = (questions || []).length;
  const accuracy = total ? Math.round((correct / total) * 100) : 0;
  const weakTopics = [...wrongTopicCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([topic]) => topic);

  return {
    correct,
    total,
    answered,
    unanswered: total - answered,
    accuracy,
    bySubject: [...bySubject.values()],
    weakTopics,
  };
}

// Human label for a combination, e.g. "English • Biology • Chemistry • Physics"
export function combinationLabel(subjects) {
  return (subjects || []).filter(Boolean).join(' • ');
}

// Plan how many RPC calls to make for a section given the 50-row RPC cap.
// Returns array of batch sizes, e.g. needed=60 → [50, 10].
export function planFetchBatches(needed, batchSize = QUESTION_FETCH_BATCH_SIZE) {
  const batches = [];
  let remaining = Math.max(0, needed);
  while (remaining > 0) {
    const size = Math.min(batchSize, remaining);
    batches.push(size);
    remaining -= size;
  }
  return batches;
}

// Fetch exam questions section by section using the existing
// get_random_jamb_practice_questions RPC (capped at 50 rows per call).
// planFetchBatches decides the call sizes; repeat calls are made until the
// quota is met or the bank runs dry; duplicate ids across calls are dropped.
//
// Fallback: if the RPC is not present in the database yet (the migration
// defining it may still be pending — which is exactly the state production
// was in when this was written), the questions are drawn straight from the
// past_questions table with client-side randomisation. RLS allows
// authenticated reads of that table today, so the exam still works and the
// student never sees an empty page.
//
// supabase: a browser/server client with an authenticated session
//           (anything exposing .rpc() and .from()).
// plan: the object returned by buildExamPlan (sections[].included used).
const QUESTION_COLUMNS =
  'id, subject, topic, year, question, option_a, option_b, option_c, option_d, correct_answer, explanation';

export async function fetchExamQuestions(supabase, plan) {
  const collected = [];
  const fetchedCounts = {};
  const errors = [];
  const seen = new Set();

  let rpcAvailable = true;
  try {
    const probe = await supabase.rpc('get_random_jamb_practice_questions', {
      p_subject: null,
      p_topic: null,
      p_curriculum_topic_id: null,
      p_limit: 1,
    });
    if (probe.error && /function|PGRST202|schema cache/i.test(probe.error.message || '')) {
      rpcAvailable = false;
    }
  } catch {
    rpcAvailable = false;
  }

  for (const section of plan?.sections || []) {
    const needed = section.included;
    if (!needed) continue;
    const sectionQuestions = [];

    if (rpcAvailable) {
      for (const batchSize of planFetchBatches(needed)) {
        const { data, error } = await supabase.rpc('get_random_jamb_practice_questions', {
          p_subject: section.subject,
          p_topic: null,
          p_curriculum_topic_id: null,
          p_limit: batchSize,
        });
        if (error) {
          errors.push(`${section.subject}: ${error.message}`);
          break;
        }
        const fresh = (data || []).filter((q) => q && q.id && !seen.has(q.id));
        for (const q of fresh) seen.add(q.id);
        sectionQuestions.push(...fresh);
        if (!fresh.length) break; // bank exhausted
        if (sectionQuestions.length >= needed) break;
      }

      // Catch-up calls: random() can return rows we already collected, so
      // the planned batches may leave the section slightly short. Ask again
      // for exactly what is missing (bounded) before giving up.
      let catchUps = 0;
      while (sectionQuestions.length < needed && catchUps < 3) {
        const missing = needed - sectionQuestions.length;
        const { data, error } = await supabase.rpc('get_random_jamb_practice_questions', {
          p_subject: section.subject,
          p_topic: null,
          p_curriculum_topic_id: null,
          p_limit: missing,
        });
        if (error) break;
        const fresh = (data || []).filter((q) => q && q.id && !seen.has(q.id));
        for (const q of fresh) seen.add(q.id);
        sectionQuestions.push(...fresh);
        catchUps++;
        if (!fresh.length) break; // genuinely exhausted
      }
    } else {
      // Table fallback: pull every question for the subject (RLS allows it),
      // then sample down to the quota in the browser.
      const pageSize = 1000;
      let allRows = [];
      for (let offset = 0; offset < 20; offset++) {
        const { data, error } = await supabase
          .from('past_questions')
          .select(QUESTION_COLUMNS)
          .eq('exam_type', 'JAMB')
          .filter('subject', 'eq', section.subject)
          .range(offset * pageSize, offset * pageSize + pageSize - 1);
        if (error) {
          errors.push(`${section.subject}: ${error.message}`);
          break;
        }
        allRows.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }
      // Fisher–Yates shuffle, then take what we need.
      for (let i = allRows.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [allRows[i], allRows[j]] = [allRows[j], allRows[i]];
      }
      const fresh = allRows.filter((q) => q && q.id && !seen.has(q.id)).slice(0, needed);
      for (const q of fresh) seen.add(q.id);
      sectionQuestions.push(...fresh);
    }

    fetchedCounts[section.subject] = sectionQuestions.length;
    collected.push(...sectionQuestions);
  }

  return { questions: collected, fetchedCounts, errors, rpcAvailable };
}
