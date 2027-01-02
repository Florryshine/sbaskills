export const OFFLINE_QUESTION_CACHE_KEY = 'sba:offline:past-questions:v1';
export const OFFLINE_QUESTION_CACHE_LIMIT = 100;

export function createOfflineQuestionSnapshot(questions, filters = {}) {
  if (!Array.isArray(questions)) throw new TypeError('Questions must be an array');
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    filters: {
      searchTerm: String(filters.searchTerm || ''),
      subject: String(filters.subject || ''),
      year: String(filters.year || ''),
      examType: String(filters.examType || ''),
    },
    questions: questions.slice(0, OFFLINE_QUESTION_CACHE_LIMIT),
  };
}

export function parseOfflineQuestionSnapshot(raw) {
  if (!raw) return null;
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (value?.version !== 1 || !Array.isArray(value.questions)) return null;
    return {
      ...value,
      questions: value.questions.slice(0, OFFLINE_QUESTION_CACHE_LIMIT),
    };
  } catch {
    return null;
  }
}
