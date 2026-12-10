'use strict';

function finiteTimes(values, durationSeconds, limit = 2048) {
  if (!Array.isArray(values)) return [];
  const sorted = values
    .filter((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= durationSeconds)
    .sort((a, b) => a - b);
  const unique = [];
  for (const value of sorted) {
    if (!unique.length || value - unique[unique.length - 1] > 0.015) unique.push(value);
    if (unique.length >= limit) break;
  }
  return unique;
}

/** Converts analysis seconds into a renderer-neutral, frame-addressable event contract. */
function buildMusicReactiveEvents(analysis, options = {}) {
  const duration = Number(options.durationSeconds);
  const durationSeconds = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const fpsValue = Number(options.fps);
  const fps = Number.isFinite(fpsValue) && fpsValue >= 1 && fpsValue <= 120 ? fpsValue : 30;
  if (!analysis || !durationSeconds) return { version: 1, fps, durationSeconds, events: [], energy: [], source: analysis?.source || 'unavailable' };

  const events = [];
  const downbeats = finiteTimes(analysis.downbeats?.times, durationSeconds, 512);
  const sections = Array.isArray(analysis.sections) ? analysis.sections : [];
  const sectionEvents = sections.slice(0, 128).flatMap((section) => {
    const start = Number(section?.start_sec);
    if (!Number.isFinite(start) || start < 0 || start > durationSeconds) return [];
    return [{ type: 'section', timeSec: start, frame: Math.round(start * fps), strength: 1, label: String(section.label || 'section').slice(0, 32) }];
  });
  // Reserve capacity for every downbeat and section marker before limiting
  // ordinary beats, so long tracks keep their structural events through the end.
  const beatBudget = Math.max(0, 2048 - downbeats.length - sectionEvents.length);
  const beats = finiteTimes(analysis.beat_times, durationSeconds, beatBudget);
  for (const timeSec of beats) {
    events.push({ type: 'beat', timeSec, frame: Math.round(timeSec * fps), strength: 0.55 });
  }
  for (const timeSec of downbeats) {
    events.push({ type: 'downbeat', timeSec, frame: Math.round(timeSec * fps), strength: 1 });
  }
  events.push(...sectionEvents);
  const eventOrder = { downbeat: 0, beat: 1, section: 2 };\n  events.sort((a, b) => a.frame - b.frame || (eventOrder[a.type] ?? 3) - (eventOrder[b.type] ?? 3));
  const energyRaw = Array.isArray(analysis.energy_envelope) ? analysis.energy_envelope : [];
  const energy = energyRaw.slice(0, 1024).flatMap((point) => {
    const timeSec = Number(point?.time_sec);
    const value = Number(point?.normalized);
    if (!Number.isFinite(timeSec) || timeSec < 0 || timeSec > durationSeconds || !Number.isFinite(value)) return [];
    return [{ timeSec, frame: Math.round(timeSec * fps), value: Math.max(0, Math.min(1, value)) }];
  });
  return { version: 1, fps, durationSeconds, events, energy, source: analysis.source || 'audio_analysis' };
}

module.exports = { buildMusicReactiveEvents };
