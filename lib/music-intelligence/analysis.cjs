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
      timeout: options.timeout || 5 * 60 * 1000,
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

module.exports = { parseDetectedBpm, parseTimeEvents, summarizeBeatGrid, analyseAudioFile };
