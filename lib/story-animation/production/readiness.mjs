/**
 * Production acceptance contract for SBA animation engines.
 *
 * This is deliberately a gate, not a renderer. An engine is production-ready only
 * when its real adapter supplies evidence for every required stage. Preview
 * compositions and orchestration manifests cannot satisfy this contract.
 */
export const REQUIRED_PRODUCTION_STAGES = Object.freeze([
  'topic-to-script',
  'script-to-scenes',
  'narration',
  'audio-synchronisation',
  'engine-render',
  'mp4-export',
  'r2-upload',
  'supabase-job-metadata',
  'failure-recovery',
]);

export const ANIMATION_ENGINE_IDS = Object.freeze([
  'story-motion',
  'stick-figure',
  'zach-3d',
]);

export function evaluateProductionReadiness(engineId, evidence = {}) {
  if (!ANIMATION_ENGINE_IDS.includes(engineId)) {
    throw new Error(`Unsupported animation engine: ${engineId || 'missing'}.`);
  }

  const missingStages = REQUIRED_PRODUCTION_STAGES.filter((stage) => {
    const item = evidence[stage];
    return !item || item.status !== 'passed' || typeof item.proof !== 'string' || !item.proof.trim();
  });

  return Object.freeze({
    engineId,
    productionReady: missingStages.length === 0,
    missingStages,
    checkedStages: REQUIRED_PRODUCTION_STAGES.length,
  });
}

export function assertProductionReady(engineId, evidence = {}) {
  const result = evaluateProductionReadiness(engineId, evidence);
  if (!result.productionReady) {
    throw new Error(
      `Engine "${engineId}" is not production-ready. Missing verified stages: ${result.missingStages.join(', ')}.`,
    );
  }
  return result;
}
