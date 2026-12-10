'use strict';

/**
 * Match a narration word onset to a nearby measured beat without retiming speech.
 * Word timestamps remain authoritative; this only returns a visual emphasis cue.
 */
function matchWordToBeat(wordStartSec, events, options = {}) {
  const tolerance = Number(options.toleranceSeconds);
  const toleranceSeconds = Number.isFinite(tolerance) && tolerance >= 0 && tolerance <= 0.5 ? tolerance : 0.12;
  const start = Number(wordStartSec);
  const noMatch = { matched: false, type: null, strength: 0, deltaSec: null };
  if (!Number.isFinite(start) || start < 0 || !Array.isArray(events)) return noMatch;

  let best = null;
  for (const event of events) {
    if (event?.type !== 'beat' && event?.type !== 'downbeat') continue;
    const time = event.timeSec;
    if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) continue;
    const delta = Math.abs(time - start);
    if (delta > toleranceSeconds) continue;
    if (!best || delta < best.delta || (delta === best.delta && event.type === 'downbeat')) {
      best = { delta, type: event.type, strength: Number.isFinite(Number(event.strength)) ? Math.max(0, Math.min(1, Number(event.strength))) : (event.type === 'downbeat' ? 1 : 0.55) };
    }
  }
  if (!best) return noMatch;
  return {
    matched: true,
    type: best.type,
    strength: best.strength * Math.max(0, 1 - (best.delta / Math.max(0.001, toleranceSeconds)) ** 2),
    deltaSec: Number(best.delta.toFixed(4)),
  };
}

module.exports = { matchWordToBeat };
