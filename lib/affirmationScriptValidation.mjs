const GENERIC_STARTERS = new Set([
  'i will not fail.',
  'i am prepared for success.',
  'i am capable of scoring 300+.',
  'i will stay focused.',
  'every day, i am getting better.',
  'i will walk into that exam hall with confidence.',
]);

export function validateAffirmationScript(script, requestedCount) {
  if (!script || typeof script !== 'object' || Array.isArray(script)) return false;
  if (typeof script.intro !== 'string' || !script.intro.trim()) return false;
  if (!Array.isArray(script.affirmations) || script.affirmations.length !== requestedCount) return false;

  const affirmations = script.affirmations.map((item) =>
    typeof item === 'string' ? item.trim().replace(/\\s+/g, ' ') : ''
  );
  if (affirmations.some((item) => !item || item.length < 12 || item.length > 220)) return false;

  const normalized = affirmations.map((item) => item.toLowerCase().replace(/[.!?]+$/g, '').trim());
  if (new Set(normalized).size !== requestedCount) return false;
  if (normalized.some((item) => GENERIC_STARTERS.has(item + '.'))) return false;

  // An affirmation sequence should be written in the student's own voice,
  // not as generic third-person motivational advice.
  const firstPersonCount = affirmations.filter((item) => /^(i|i'm|i am|i can|i will|i choose|i have|i learn|i believe|i deserve|i trust)\\b/i.test(item)).length;
  return firstPersonCount >= Math.ceil(requestedCount * 0.8);
}
