export function withTimeout(operation, timeoutMs, label = 'Operation', onTimeout) {
  if (!Number.isFinite(timeoutMs)) return Promise.resolve().then(operation);

  let timer;
  return Promise.race([
    Promise.resolve().then(operation),
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        try { onTimeout?.(); } catch {}
        reject(new Error(`${label} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}
