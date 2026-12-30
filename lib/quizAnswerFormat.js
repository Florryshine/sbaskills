// Quiz attempts are stored in two shapes in this codebase:
//   • /quiz/[id]      → answers[questionId] = "b"            (letter, keyed by id)
//   • /quizzes/[id]   → answers[index]       = "Photosynthesis" (option text, keyed by index)
// and quiz_questions.correct_answer may itself be either a letter or the
// option text. These helpers normalise everything to a lower-case letter so
// scoring and corrections agree regardless of which page created the attempt.

export const ANSWER_LETTERS = ['a', 'b', 'c', 'd', 'e'];

export function optionText(question, letter) {
  return String(question?.[`option_${letter}`] ?? '').trim();
}

/** "B", "b", "b)", "B. Text", or the exact option text → "b". Returns '' when it cannot be resolved. */
export function resolveAnswerLetter(question, value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (/^[a-e]$/i.test(raw)) return raw.toLowerCase();
  const letters = ANSWER_LETTERS.filter((letter) => optionText(question, letter));
  const byText = letters.find((letter) => optionText(question, letter).toLowerCase() === raw.toLowerCase());
  if (byText) return byText;
  const m = raw.match(/^([a-e])(?:[).:\-\s]|$)/i);
  if (m && (!question || optionText(question, m[1].toLowerCase()) || letters.length === 0)) return m[1].toLowerCase();
  return '';
}

/** Reads the stored answer for a question from either attempt shape. */
export function storedAnswer(answers, question, index) {
  if (!answers) return undefined;
  return answers[question.id] ?? answers[String(index)] ?? answers[index];
}

/** True when the stored answer matches the key, tolerant of both shapes. */
export function isAnswerCorrect(question, answers, index) {
  const selected = resolveAnswerLetter(question, storedAnswer(answers, question, index));
  const correct = resolveAnswerLetter(question, question.correct_answer);
  return !!selected && !!correct && selected === correct;
}

/** "b" + question → "B. Photosynthesis" (falls back to the raw value). */
export function formatAnswer(question, rawValue) {
  const letter = resolveAnswerLetter(question, rawValue);
  const text = letter ? optionText(question, letter) : '';
  return letter ? `${letter.toUpperCase()}. ${text}` : (String(rawValue ?? '').trim() || '');
}
