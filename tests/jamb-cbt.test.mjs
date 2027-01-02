import test from 'node:test';
import assert from 'node:assert/strict';

import {
  UTME_ENGLISH_QUESTIONS,
  UTME_SUBJECT_QUESTIONS,
  UTME_TOTAL_QUESTIONS,
  UTME_DURATION_SECONDS,
  PRESET_COMBINATIONS,
  buildExamPlan,
  combinationLabel,
  computeExamResults,
  examDurationSeconds,
  fetchExamQuestions,
  formatClock,
  getPreset,
  isEnglish,
  mapSubjectsToBank,
  planFetchBatches,
  resolveSubject,
  subjectQuota,
  validateCombination,
} from '../lib/jamb-exam.js';

// ---------------------------------------------------------------------------
// Subject catalog
// ---------------------------------------------------------------------------

test('UTME structure constants match the official exam shape', () => {
  assert.equal(UTME_ENGLISH_QUESTIONS, 60);
  assert.equal(UTME_SUBJECT_QUESTIONS, 40);
  assert.equal(UTME_TOTAL_QUESTIONS, 180); // 60 + 3 × 40
  assert.equal(UTME_DURATION_SECONDS, 7200); // 2 hours
});

test('resolveSubject maps known spellings to canonical names', () => {
  assert.equal(resolveSubject('crs').name, 'CRS');
  assert.equal(resolveSubject('Christian Religious Studies').name, 'CRS');
  assert.equal(resolveSubject('c.r.s').name, 'CRS');
  assert.equal(resolveSubject('literature').name, 'Literature in English');
  assert.equal(resolveSubject('Literature-in-English').name, 'Literature in English');
  assert.equal(resolveSubject('use of english').name, 'English');
  assert.equal(resolveSubject('  English  ').name, 'English');
  assert.equal(resolveSubject('Islamic Studies').name, 'IRS');
});

test('resolveSubject passes unknown subjects through so extra bank subjects keep working', () => {
  const resolved = resolveSubject('Agricultural Science');
  assert.equal(resolved.name, 'Agricultural Science'); // also canonical
  const unknown = resolveSubject('Some Custom Subject');
  assert.equal(unknown.name, 'Some Custom Subject');
});

test('only English is compulsory and gets the 60-question quota', () => {
  assert.ok(isEnglish('English'));
  assert.ok(isEnglish('Use of English'));
  assert.ok(!isEnglish('Mathematics'));
  assert.equal(subjectQuota('English'), 60);
  assert.equal(subjectQuota('Use of English'), 60);
  assert.equal(subjectQuota('Physics'), 40);
  assert.equal(subjectQuota('Government'), 40);
});

// ---------------------------------------------------------------------------
// Preset combinations
// ---------------------------------------------------------------------------

test('every preset is a valid four-subject combination with English first', () => {
  assert.ok(PRESET_COMBINATIONS.length >= 8);
  for (const preset of PRESET_COMBINATIONS) {
    assert.equal(preset.subjects.length, 4, `${preset.key} must have four subjects`);
    assert.ok(isEnglish(preset.subjects[0]), `${preset.key} must start with English`);
    const validation = validateCombination(preset.subjects);
    assert.ok(validation.ok, `${preset.key} must validate: ${validation.issues.join('; ')}`);
  }
});

test('presets include science, arts and social science streams', () => {
  const streams = new Set(PRESET_COMBINATIONS.map((p) => p.stream));
  assert.ok(streams.has('science'));
  assert.ok(streams.has('arts'));
  assert.ok(streams.has('social'));
});

test('getPreset finds a preset by key and rejects unknown keys', () => {
  const preset = getPreset('arts-lit-gov-crs');
  assert.ok(preset);
  assert.deepEqual(preset.subjects, ['English', 'Literature in English', 'Government', 'CRS']);
  assert.equal(getPreset('nope'), null);
});

// ---------------------------------------------------------------------------
// Combination validation
// ---------------------------------------------------------------------------

test('validateCombination enforces the UTME rules', () => {
  assert.ok(validateCombination(['English', 'Biology', 'Chemistry', 'Physics']).ok);
  assert.ok(validateCombination(['English', 'Biology']).ok); // two subjects minimum while banks are thin
  assert.ok(!validateCombination(['Biology', 'Chemistry', 'Physics']).ok); // no English
  assert.ok(!validateCombination(['English', 'Biology', 'Biology', 'Physics']).ok); // duplicate
  assert.ok(!validateCombination(['English', 'Biology', 'Chemistry', 'Physics', 'Mathematics']).ok); // > 4
  assert.ok(!validateCombination(['English']).ok); // < 2
  assert.ok(!validateCombination([]).ok);
});

// ---------------------------------------------------------------------------
// Exam planning (bank honesty)
// ---------------------------------------------------------------------------

test('buildExamPlan produces a full UTME structure when the bank supports it', () => {
  const plan = buildExamPlan(
    ['English', 'Biology', 'Chemistry', 'Physics'],
    { English: 70, Biology: 50, Chemistry: 45, Physics: 44 }
  );
  assert.ok(plan.fullStructure);
  assert.ok(plan.canStart);
  assert.equal(plan.totalQuestions, 180);
  assert.equal(plan.sections[0].included, 60); // English capped at quota
  assert.equal(plan.sections[1].included, 40);
  assert.deepEqual(plan.warnings, []);
});

test('buildExamPlan reports shortfalls instead of inventing questions', () => {
  const plan = buildExamPlan(
    ['English', 'Biology', 'Chemistry', 'Physics'],
    { English: 0, Biology: 30, Chemistry: 45, Physics: 44 }
  );
  assert.ok(plan.canStart);
  assert.equal(plan.sections[0].included, 0); // English stays empty
  assert.equal(plan.sections[0].shortfall, 60);
  assert.equal(plan.sections[1].included, 30); // shortened, not padded
  assert.equal(plan.sections[1].shortfall, 10);
  assert.equal(plan.totalQuestions, 110); // 0 + 30 + 40 + 40
  assert.ok(plan.emptySections.length === 1);
  assert.ok(plan.warnings.some((w) => w.includes('English')));
  assert.ok(plan.warnings.some((w) => w.includes('Biology: 30 of 40')));
});

test('buildExamPlan refuses to start with an empty bank', () => {
  const plan = buildExamPlan(['English', 'Biology'], {});
  assert.equal(plan.canStart, false);
  assert.equal(plan.totalQuestions, 0);
});

test('mapSubjectsToBank matches canonical names to the names the bank stores', () => {
  const bank = ['Physics', 'Biology', 'Chemistry', 'CRS', 'Mathematics'];
  assert.deepEqual(
    mapSubjectsToBank(['English', 'Christian Religious Studies', 'Physics'], bank),
    ['English', 'CRS', 'Physics']
  );
  // Unknown-in-bank subjects are preserved so the plan can report them.
  assert.deepEqual(mapSubjectsToBank(['English', 'Economics'], bank), ['English', 'Economics']);
});

// ---------------------------------------------------------------------------
// Duration and clock
// ---------------------------------------------------------------------------

test('examDurationSeconds scales at 40 seconds per question and caps at 2 hours', () => {
  assert.equal(examDurationSeconds(180), 7200); // exactly the official exam
  assert.equal(examDurationSeconds(120), 4800);
  assert.equal(examDurationSeconds(90), 3600);
  assert.equal(examDurationSeconds(500), 7200); // capped
  assert.equal(examDurationSeconds(0), 0);
});

test('formatClock renders minutes and hours consistently', () => {
  assert.equal(formatClock(7200), '2:00:00');
  assert.equal(formatClock(4800), '1:20:00');
  assert.equal(formatClock(2400), '40:00');
  assert.equal(formatClock(65), '01:05');
  assert.equal(formatClock(5), '00:05');
  assert.equal(formatClock(0), '00:00');
});

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

const qs = (id, subject, topic, correct, answer) => ({
  id,
  subject,
  topic,
  question: `Q ${id}`,
  option_a: 'a',
  option_b: 'b',
  option_c: 'c',
  option_d: 'd',
  correct_answer: correct,
  ...(answer ? { explanation: answer } : {}),
});

test('computeExamResults grades overall and per-subject scores', () => {
  const questions = [
    qs(1, 'English', 'Comprehension', 'a'),
    qs(2, 'English', 'Lexis', 'b'),
    qs(3, 'Biology', 'Genetics', 'c'),
    qs(4, 'Biology', 'Ecology', 'a'),
    qs(5, 'Chemistry', 'Organic', 'd'),
  ];
  const answers = { 1: 'a', 2: 'a', 3: 'c', 4: 'b' };
  const results = computeExamResults(questions, answers);

  assert.equal(results.total, 5);
  assert.equal(results.correct, 2); // q1 + q3
  assert.equal(results.answered, 4);
  assert.equal(results.unanswered, 1);
  assert.equal(results.accuracy, 40);

  const english = results.bySubject.find((s) => s.subject === 'English');
  const biology = results.bySubject.find((s) => s.subject === 'Biology');
  const chemistry = results.bySubject.find((s) => s.subject === 'Chemistry');
  assert.deepEqual([english.correct, english.total], [1, 2]);
  assert.deepEqual([biology.correct, biology.total], [1, 2]);
  assert.deepEqual([chemistry.correct, chemistry.total], [0, 1]);

  // Wrong answers bubble up their topics, unanswered ones do not.
  assert.ok(results.weakTopics.includes('Lexis'));
  assert.ok(results.weakTopics.includes('Ecology'));
  assert.ok(results.weakTopics.includes('Organic'));
  assert.ok(!results.weakTopics.includes('Comprehension')); // was correct
});

test('computeExamResults is case-insensitive on letters and tolerates missing data', () => {
  const questions = [qs(1, 'Physics', null, 'A')];
  const results = computeExamResults(questions, { 1: 'a' });
  assert.equal(results.correct, 1);
  assert.equal(computeExamResults([], {}).total, 0);
  assert.equal(computeExamResults(null, null).accuracy, 0);
});

test('combinationLabel joins subjects for attempt history', () => {
  assert.equal(combinationLabel(['English', 'Biology', 'Chemistry', 'Physics']), 'English • Biology • Chemistry • Physics');
});

// ---------------------------------------------------------------------------
// RPC fetch batching
// ---------------------------------------------------------------------------

test('planFetchBatches splits quotas around the 50-row RPC cap', () => {
  assert.deepEqual(planFetchBatches(60), [50, 10]);
  assert.deepEqual(planFetchBatches(40), [40]);
  assert.deepEqual(planFetchBatches(100), [50, 50]);
  assert.deepEqual(planFetchBatches(0), []);
  assert.deepEqual(planFetchBatches(7), [7]);
});

test('fetchExamQuestions batches per section, dedupes and reports shortfalls', async () => {
  const calls = [];
  const rpc = async (_name, args) => {
    calls.push(args);
    const subject = args.p_subject;
    const existing = calls.filter((c) => c.p_subject === subject).length; // call number for this subject
    const bank = {
      English: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'],
      Biology: ['b1', 'b2'],
    }[subject] || [];
    // Emulate random() overlap: each call returns the same rows.
    return {
      data: bank.map((id) => ({
        id,
        subject,
        topic: null,
        year: 2023,
        question: `${subject} ${id}`,
        option_a: 'a',
        option_b: 'b',
        option_c: 'c',
        option_d: 'd',
        correct_answer: 'a',
        explanation: 'because',
      })),
      error: null,
    };
  };

  const plan = buildExamPlan(['English', 'Biology'], { English: 6, Biology: 2 });
  // planFetchBatches cap: 6 English and 2 Biology are under 50, single call each.
  const { questions, fetchedCounts, errors, rpcAvailable } = await fetchExamQuestions({ rpc }, plan);

  assert.equal(questions.length, 8);
  assert.equal(fetchedCounts.English, 6);
  assert.equal(fetchedCounts.Biology, 2);
  assert.deepEqual(errors, []);
  assert.equal(rpcAvailable, true);
  // Dedupe: each subject was requested once but the same ids returned — no doubles.
  assert.equal(new Set(questions.map((q) => q.id)).size, 8);
});

test('fetchExamQuestions surfaces RPC errors without throwing', async () => {
  const rpc = async () => ({ data: null, error: { message: 'boom' } });
  const plan = buildExamPlan(['Biology'], { Biology: 10 });
  const { questions, errors } = await fetchExamQuestions({ rpc }, plan);
  assert.deepEqual(questions, []);
  assert.equal(errors[0], 'Biology: boom');
});

test('fetchExamQuestions falls back to the past_questions table when the RPC is missing', async () => {
  // A supabase-like client whose rpc() reports PGRST202 (function not found),
  // with a working .from('past_questions') table reader.
  const bankRows = Array.from({ length: 10 }, (_, i) => ({
    id: `q${i}`,
    subject: 'Biology',
    topic: 'Genetics',
    year: 2023,
    question: `Question ${i}`,
    option_a: 'a',
    option_b: 'b',
    option_c: 'c',
    option_d: 'd',
    correct_answer: 'a',
    explanation: 'because',
  }));

  const rpc = async () => ({
    data: null,
    error: { code: 'PGRST202', message: 'Could not find the function public.get_random_jamb_practice_questions in the schema cache' },
  });
  const from = (table) => ({
    select: () => ({
      eq: () => ({
        filter: () => ({
          range: async () => ({ data: bankRows, error: null }),
        }),
      }),
    }),
  });

  const plan = buildExamPlan(['Biology'], { Biology: 40 });
  const { questions, fetchedCounts, errors, rpcAvailable } = await fetchExamQuestions({ rpc, from }, plan);
  assert.equal(rpcAvailable, false);
  assert.equal(questions.length, 10); // bank only holds 10 — honesty preserved
  assert.equal(fetchedCounts.Biology, 10);
  assert.deepEqual(errors, []);
  assert.equal(new Set(questions.map((q) => q.id)).size, 10);
});
