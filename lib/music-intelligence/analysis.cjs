'use strict';

const path = require('node:path');
const { execFile: execFileCallback } = require('node:child_process');
const { promisify } = require('node:util');
const execFile = promisify(execFileCallback);

/**
 * Normalizes Aubio event output and derives a conservative beat-grid summary.
 * Times are seconds from the source audio's start. Missing/invalid analyser
 * output is represented by an empty grid rather than fabricated timing.
 */

function parseDetectedBpm(output) {
  const lines = String(output || '').split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*(?:BPM\s*[:=]\s*)?(\d{2,3}(?:\.\d+)?)\s*$/i);
    const bpm = match ? Number(match[1]) : NaN;
    if (Number.isFinite(bpm) && bpm >= 40 && bpm <= 240) return bpm;
  }
  return null;
}

function parseTimeEvents(output) {
  const values = String(output || '').split(/\r?\n/)
    .map((line) => {
      const match = line.trim().match(/^(?:[0-9]+\s+)?([0-9]+(?:\.[0-9]+)?)$/);
      return match ? Number(match[1]) : NaN;
    })
    .filter((value) => Number.isFinite(value) && value >= 0)
    .sort((a, b) => a - b);

  const unique = [];
  for (const value of values) {
    if (!unique.length || value - unique[unique.length - 1] > 0.015) unique.push(value);
  }
  return unique;
}

function summarizeBeatGrid(beatTimes) {
  const times = Array.isArray(beatTimes)
    ? beatTimes.filter((value) => Number.isFinite(value) && value >= 0).slice().sort((a, b) => a - b)
    : [];
  const intervals = [];
  for (let i = 1; i < times.length; i += 1) {
    const interval = times[i] - times[i - 1];
    if (interval >= 0.25 && interval <= 1.5) intervals.push(interval);
  }
  if (intervals.length < 2) {
    return { beat_count: times.length, bpm: null, confidence: 0, mean_interval_sec: null };
  }
  const mean = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
  const variance = intervals.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / intervals.length;
  const cv = Math.sqrt(variance) / mean;
  const bpm = 60 / mean;
  const confidence = Math.max(0, Math.min(1, 1 - cv * 2.5));
  return {
    beat_count: times.length,
    bpm: bpm >= 40 && bpm <= 240 ? Number(bpm.toFixed(2)) : null,
    confidence: Number(confidence.toFixed(3)),
    mean_interval_sec: Number(mean.toFixed(5)),
  };
}

async function analyseAudioFile(file, options = {}) {
  const script = path.resolve(__dirname, '../../music-analysis/analyze.py');
  try {
    const { stdout } = await execFile(options.python || process.env.PYTHON || 'python3', [script, file], {
      timeout: options.timeout || 120 * 1000,
      maxBuffer: 24 * 1024 * 1024,
    });
    const result = JSON.parse(stdout);
    if (!result || result.error || result.analyzer !== 'librosa' || result.version !== 2) {
      throw new Error(result?.error || 'The local analyzer returned an unsupported result.');
    }
    return result;
  } catch (error) {
    console.warn('[music-intelligence] full DSP analysis unavailable:', error.message);
    return null;
  }
}


/**
 * Compare an authored SBA Timeline with events measured from the final render.
 * The authored timeline is never modified. A suggested offset is diagnostic
 * metadata only and is eligible only with a stable, sufficiently populated grid.
 */
function verifyTimelineAgainstAudio(timeline, analysis, options = {}) {
  const expected = Array.isArray(timeline?.beatTimes)
    ? timeline.beatTimes.filter((value) => Number.isFinite(value) && value >= 0)
    : [];
  const actual = Array.isArray(analysis?.beat_times)
    ? analysis.beat_times.filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b)
    : [];
  const duration = Number(analysis?.duration_seconds);
  const audioDuration = Number.isFinite(duration) && duration > 0 ? duration : null;
  const confidence = Number(analysis?.rhythm?.confidence ?? analysis?.tempo?.confidence ?? 0);
  const tolerance = Number.isFinite(options.beatToleranceSec) ? options.beatToleranceSec : 0.45;
  let paired = [];
  if (expected.length && actual.length) {
    const initialOffset = actual[0] - expected[0];
    const used = new Set();
    for (const expectedTime of expected) {
      let bestIndex = -1, bestDelta = Infinity;
      for (let i = 0; i < actual.length; i += 1) {
        if (used.has(i)) continue;
        const delta = Math.abs(actual[i] - (expectedTime + initialOffset));
        if (delta < bestDelta) { bestDelta = delta; bestIndex = i; }
      }
      const beatSec = Number(timeline?.secPerBeat) > 0 ? Number(timeline.secPerBeat) : 0.5;
      if (bestIndex >= 0 && bestDelta <= Math.max(0.12, beatSec * tolerance)) {
        used.add(bestIndex);
        paired.push({ expected: expectedTime, actual: actual[bestIndex], drift: actual[bestIndex] - expectedTime });
      }
    }
  }
  const sortedDrifts = paired.map((item) => item.drift).sort((a, b) => a - b);
  const median = (values) => {
    if (!values.length) return null;
    const middle = Math.floor(values.length / 2);
    return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  };
  const offset = median(sortedDrifts);
  const residuals = sortedDrifts.map((value) => Math.abs(value - offset)).sort((a, b) => a - b);
  const p95 = residuals.length ? residuals[Math.min(residuals.length - 1, Math.ceil(residuals.length * 0.95) - 1)] : null;
  const beatMatchRatio = expected.length ? paired.length / expected.length : 0;

  const words = [];
  for (const section of timeline?.sections || []) {
    for (const line of section.lines || []) {
      for (const word of line.words || []) {
        if (Number.isFinite(word.startSec)) words.push(word);
      }
    }
  }
  const withinDuration = audioDuration === null ? [] : words.filter((word) => word.startSec >= 0 && word.startSec < audioDuration);
  const onsets = Array.isArray(analysis?.onset_times)
    ? analysis.onset_times.filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b)
    : [];
  const onsetTolerance = Number.isFinite(options.wordOnsetToleranceSec) ? options.wordOnsetToleranceSec : 0.22;
  const matchedWords = offset === null ? 0 : withinDuration.filter((word) =>
    onsets.some((onset) => Math.abs(onset - (word.startSec + offset)) <= onsetTolerance)
  ).length;
  const lyricCoverage = withinDuration.length ? matchedWords / withinDuration.length : 0;
  const eligible = paired.length >= 8 && beatMatchRatio >= 0.7 && confidence >= 0.75 && offset !== null && p95 !== null && p95 <= 0.08 && Math.abs(offset) <= 0.5;

  return {
    version: 1,
    status: paired.length >= 8 ? 'verified' : 'insufficient_data',
    source_of_truth: 'authored_timeline',
    audio_duration_seconds: audioDuration,
    beat_drift: {
      expected_beats: expected.length,
      matched_beats: paired.length,
      match_ratio: Number(beatMatchRatio.toFixed(3)),
      median_ms: offset === null ? null : Math.round(offset * 1000),
      residual_p95_ms: p95 === null ? null : Math.round(p95 * 1000),
      analyzer_confidence: Number.isFinite(confidence) ? confidence : 0,
    },
    lyric_timing: {
      total_words: words.length,
      within_audio_duration: withinDuration.length,
      matched_words: matchedWords,
      coverage: Number(lyricCoverage.toFixed(3)),
      onset_match_tolerance_ms: Math.round(onsetTolerance * 1000),
      note: 'Onset proximity is a timing proxy; instrumental transients can match and sung words may not produce distinct onsets.',
    },
    alignment: {
      auto_correction_eligible: eligible,
      suggested_visual_offset_ms: eligible ? Math.round(offset * 1000) : null,
      applied: false,
      note: 'Diagnostic only. The authored Timeline and rendered frames are not modified.',
    },
  };
}

module.exports = { parseDetectedBpm, parseTimeEvents, summarizeBeatGrid, analyseAudioFile, verifyTimelineAgainstAudio };
