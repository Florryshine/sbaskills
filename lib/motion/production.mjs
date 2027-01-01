// Pure production helpers shared by the Motion Graphics worker and tests.
// Kept free of Supabase/Remotion side effects so every rule can be unit
// tested without a live worker run.

import { wordsFor, estimateDurationSeconds } from './estimate.js';

// Speaking rate used across the motion engine (~2.6 spoken words per second).
export const WORDS_PER_SECOND = 2.6;

// Cumulative scene boundaries in seconds from the CURRENT (measured) scene
// durations. The direction stage plans music impacts on estimated durations;
// narration re-times every scene, so the boundaries must be rebuilt before the
// music bed is rendered or the final composition is fed its spec.
export function sceneBoundariesFromDurations(scenes) {
  const boundaries = [];
  let cursor = 0;
  for (const scene of scenes || []) {
    boundaries.push(Number(cursor.toFixed(3)));
    cursor += Number(scene.durationSeconds) || 3;
  }
  return boundaries;
}

export function alignMusicPlan(musicPlan, scenes) {
  if (!musicPlan || typeof musicPlan !== 'object') return musicPlan;
  return { ...musicPlan, sceneBoundaries: sceneBoundariesFromDurations(scenes) };
}

// An uploaded full-track narration is stored once under the `__shared__` key;
// per-scene entries only carry timing data for captions. The composition
// plays the shared track once at the root instead of restarting it per scene.
export function sharedNarrationTrack(narrationMap) {
  const shared = narrationMap?.__shared__;
  if (!shared?.audioUrl) return null;
  return { url: shared.audioUrl, volume: shared.volume ?? 1, durationSeconds: shared.durationSeconds ?? null };
}

export function sceneNarrationForComposition(narrationMap) {
  if (!narrationMap || typeof narrationMap !== 'object') return {};
  return Object.fromEntries(Object.entries(narrationMap).filter(([key]) => key !== '__shared__'));
}

export function scriptWordBudget(targetDurationSeconds) {
  const seconds = Math.max(20, Math.min(600, Number(targetDurationSeconds) || 30));
  return Math.round(seconds * WORDS_PER_SECOND);
}

// Deterministic silent-mode narration entries: no TTS involved, durations from
// the word-count estimator, captions from the estimated word timings.
export function silentNarrationForScene(scene) {
  const durationSeconds = estimateDurationSeconds(scene.narration);
  return {
    sceneId: scene.id,
    audioUrl: null,
    storagePath: null,
    silent: true,
    durationSeconds: Number(durationSeconds.toFixed(3)),
    words: wordsFor(scene.narration, durationSeconds),
  };
}

// Scene budget for the direction engine: ~10s per scene, between 10 and 60
// scenes. Short videos keep the original tight reel planning.
export function sceneBudgetForTarget(targetDurationSeconds) {
  const seconds = Number(targetDurationSeconds) || 30;
  return Math.max(10, Math.min(60, Math.round(seconds / 10)));
}

export { wordsFor, estimateDurationSeconds };
