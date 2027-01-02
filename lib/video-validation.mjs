// Shared rendered-video validation.
//
// Every SBA video engine must call validateRenderedVideo() on its final MP4
// BEFORE the job is marked completed and before the file is uploaded/registered.
// A job that produced a black, silent, truncated or unplayable video fails with
// a clear error instead of being reported as a success.
//
// The checks mirror what the stick-figure/zach-3d workers verify inline, but as
// one reusable, testable module:
//   - MP4 exists and is not suspiciously small
//   - H.264 video stream (and AAC audio when narration/audio is required)
//   - exact dimensions and frame rate
//   - duration matches the planned timeline within a tolerance
//   - no long runs of black frames (blackdetect) and never a fully black video
//
// All checks are local ffmpeg/ffprobe calls; no network or provider access.

import { spawn, spawnSync } from 'node:child_process';
import { stat } from 'node:fs/promises';

function ffprobeJson(file) {
  const result = spawnSync('ffprobe', [
    '-v', 'error', '-show_streams', '-show_format', '-of', 'json', file,
  ], { encoding: 'utf8', timeout: 60000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw new Error(`ffprobe could not be executed: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`ffprobe failed: ${(result.stderr || '').slice(0, 400)}`);
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error('ffprobe returned unparseable output.');
  }
}

function runBlackDetect(file) {
  return new Promise((resolve) => {
    // pix_th 0.10: a frame whose luma is ~10% or below counts as black; d=0.1
    // reports every run of at least 0.1s so callers can apply their own limits.
    const child = spawn('ffmpeg', [
      '-v', 'info', '-i', file, '-vf', 'blackdetect=d=0.1:pix_th=0.10', '-an', '-f', 'null', '-',
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 120000);
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', () => { clearTimeout(timer); resolve(null); });
    child.on('close', () => {
      clearTimeout(timer);
      const runs = [];
      const pattern = /black_start:\s*([0-9.]+)\s+black_end:\s*([0-9.]+)\s+black_duration:\s*([0-9.]+)/g;
      let match;
      while ((match = pattern.exec(stderr)) !== null) {
        runs.push({
          start: Number(match[1]),
          end: Number(match[2]),
          duration: Number(match[3]),
        });
      }
      resolve(runs);
    });
  });
}

function firstNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Probe a rendered media file and return a normalized report.
 * Throws when the file is missing or ffprobe cannot read it at all.
 */
export async function probeRenderedVideo(file) {
  const info = await stat(file).catch(() => {
    throw new Error(`Rendered video file is missing: ${file}`);
  });
  if (!info.isFile() || info.size <= 0) throw new Error('Rendered video file is empty.');
  const probe = ffprobeJson(file);
  const video = (probe.streams || []).find((s) => s.codec_type === 'video');
  const audio = (probe.streams || []).find((s) => s.codec_type === 'audio');
  if (!video) throw new Error('Rendered video contains no video stream.');
  const [num, den] = String(video.r_frame_rate || '0/1').split('/').map(Number);
  const fps = den ? num / den : 0;
  return {
    file,
    bytes: info.size,
    durationSeconds: firstNumber(probe.format?.duration, firstNumber(video.duration)),
    width: firstNumber(video.width),
    height: firstNumber(video.height),
    fps,
    videoCodec: video.codec_name,
    audioCodec: audio?.codec_name || null,
    hasAudioStream: Boolean(audio),
  };
}

/**
 * Full output validation. Returns the report on success; throws Error with a
 * human-readable reason on the first failed check so workers can fail the job.
 *
 * Options (all optional except file):
 *   width / height           expected pixel dimensions (default: skip check)
 *   fps                      expected frames per second (default: skip; ±0.15 tolerance)
 *   minBytes                minimum plausible file size (default 50_000)
 *   expectedDurationSeconds  planned duration; checked within durationToleranceSeconds
 *   durationToleranceSeconds absolute tolerance (default 1.5)
 *   requireAudio             the MP4 must contain an audio stream (default true)
 *   requireAudioCodec       audio codec that must be used (default 'aac')
 *   maxBlackRunSeconds       longest allowed single black run (default 0.75)
 *   maxBlackFrameRatio       max share of total runtime that may be black (default 0.04)
 *   detectBlackFrames        run blackdetect (default true)
 */
export async function validateRenderedVideo(file, options = {}) {
  const {
    width = null,
    height = null,
    fps = null,
    minBytes = 50_000,
    expectedDurationSeconds = null,
    durationToleranceSeconds = 1.5,
    requireAudio = true,
    requireAudioCodec = 'aac',
    maxBlackRunSeconds = 0.75,
    maxBlackFrameRatio = 0.04,
    detectBlackFrames = true,
  } = options;

  // Size first: a tiny file cannot be a real render and ffprobe would only
  // produce a confusing decoder error on it.
  const info = await stat(file).catch(() => {
    throw new Error(`Rendered video file is missing: ${file}`);
  });
  if (!info.isFile() || info.size <= 0) throw new Error('Rendered video file is empty.');
  if (info.size < minBytes) {
    throw new Error(`Rendered MP4 is suspiciously small (${info.size} bytes; expected at least ${minBytes}).`);
  }

  const report = await probeRenderedVideo(file);
  if (report.videoCodec !== 'h264') {
    throw new Error(`Rendered video must be H.264 (got ${report.videoCodec || 'unknown'}).`);
  }
  if (width && report.width !== width) {
    throw new Error(`Rendered video width ${report.width} does not match the requested ${width}.`);
  }
  if (height && report.height !== height) {
    throw new Error(`Rendered video height ${report.height} does not match the requested ${height}.`);
  }
  if (fps && Math.abs(report.fps - fps) > 0.15) {
    throw new Error(`Rendered video is ${report.fps.toFixed(2)} FPS; expected ${fps}.`);
  }
  if (requireAudio) {
    if (!report.hasAudioStream) {
      throw new Error('Rendered video has no audio stream; narration/music is missing from the output.');
    }
    if (requireAudioCodec && report.audioCodec !== requireAudioCodec) {
      throw new Error(`Rendered audio must be ${requireAudioCodec} (got ${report.audioCodec || 'unknown'}).`);
    }
  }
  if (!report.durationSeconds || report.durationSeconds <= 0) {
    throw new Error('Rendered video duration could not be determined.');
  }
  if (expectedDurationSeconds != null) {
    const drift = Math.abs(report.durationSeconds - expectedDurationSeconds);
    if (drift > durationToleranceSeconds) {
      throw new Error(
        `Rendered video is ${report.durationSeconds.toFixed(2)}s but the plan expected ` +
        `${expectedDurationSeconds.toFixed(2)}s (drift ${drift.toFixed(2)}s > ${durationToleranceSeconds}s).`
      );
    }
  }
  if (detectBlackFrames) {
    const blackRuns = await runBlackDetect(file);
    if (blackRuns) {
      const blackSeconds = blackRuns.reduce((sum, run) => sum + run.duration, 0);
      const longestRun = blackRuns.reduce((max, run) => Math.max(max, run.duration), 0);
      if (blackSeconds >= report.durationSeconds * 0.9) {
        throw new Error('Rendered video is (almost) entirely black; visual content is missing from the output.');
      }
      if (longestRun > maxBlackRunSeconds) {
        throw new Error(
          `Rendered video contains a black run of ${longestRun.toFixed(2)}s ` +
          `(limit ${maxBlackRunSeconds}s); visual content drops out mid-video.`
        );
      }
      if (blackSeconds > report.durationSeconds * maxBlackFrameRatio) {
        throw new Error(
          `Rendered video is black for ${blackSeconds.toFixed(2)}s of ${report.durationSeconds.toFixed(2)}s ` +
          `(more than ${(maxBlackFrameRatio * 100).toFixed(0)}% of the runtime).`
        );
      }
      report.blackRuns = blackRuns;
      report.blackSeconds = Number(blackSeconds.toFixed(3));
    }
  }
  return report;
}

/**
 * Convenience helper for engines that know their composition settings:
 * builds the options object from an orientation string + fps + duration.
 */
export function renderChecksFor({ orientation = '9:16', fps = 30, expectedDurationSeconds = null }) {
  const dims = orientation === '16:9'
    ? { width: 1920, height: 1080 }
    : orientation === '1:1'
      ? { width: 1080, height: 1080 }
      : { width: 1080, height: 1920 };
  return { ...dims, fps, expectedDurationSeconds };
}
