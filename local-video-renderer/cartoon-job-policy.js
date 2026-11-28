// Pure bounded retry policy shared by the Cartoon worker and its tests.
export function failureDisposition(job = {}) {
  const attempt = Math.max(1, Number(job.attempt_count) || 1);
  const maxAttempts = Math.max(1, Number(job.max_attempts) || 3);
  const canRetry = attempt < maxAttempts;
  return {
    canRetry,
    nextStatus: canRetry ? 'queued' : 'failed',
    nextStage: canRetry ? 'queued' : 'failed',
    nextMessage: canRetry
      ? `Attempt ${attempt} failed; queued for retry.`
      : 'Job failed after the maximum number of attempts.',
  };
}
