// Shared narration timing helpers for the Cartoon worker.
// Keep this module dependency-free so it can be tested with Node's built-in test runner.

export function splitWords(text) {
  const value = String(text ?? '').trim();
  return value ? value.split(/\s+/u).filter(Boolean) : [];
}

export function countWords(text) {
  return splitWords(text).length;
}

export function wordsFor(text, duration, lead = 0.25) {
  const words = splitWords(text);
  if (!words.length) return [];

  const totalDuration = Number.isFinite(Number(duration)) ? Math.max(0.1, Number(duration)) : 0.1;
  const safeLead = Math.min(Math.max(0, Number(lead) || 0), Math.max(0, totalDuration - 0.1));
  const span = Math.max(0.05, totalDuration - safeLead - 0.05);
  const weights = words.map((word) => {
    const visibleCharacters = [...word].filter((character) => /[\p{L}\p{N}]/u.test(character)).length;
    return Math.max(2, visibleCharacters) + 1.2;
  });
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);

  let cursor = safeLead;
  return words.map((word, index) => {
    const start = cursor;
    const end = index === words.length - 1
      ? safeLead + span
      : cursor + (span * weights[index]) / totalWeight;
    cursor = end;
    return {
      word,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
    };
  });
}
