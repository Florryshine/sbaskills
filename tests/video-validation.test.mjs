// Tests for lib/video-validation.mjs — the shared rendered-video gate every
// engine must pass before a job may be marked completed.
// Fixtures are rendered with real ffmpeg so the checks exercise the actual
// ffprobe/blackdetect pipeline, not mocks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validateRenderedVideo, probeRenderedVideo, renderChecksFor } from '../lib/video-validation.mjs';

const execFileAsync = promisify(execFile);
const WORK = await mkdtemp(path.join(tmpdir(), 'sba-video-validation-test-'));

async function ffmpeg(args) {
  await execFileAsync('ffmpeg', ['-y', '-v', 'error', ...args], { timeout: 120000 });
}

// 3s 320x570 (odd on purpose: still valid dimensions) colour video with a tone.
const GOOD = path.join(WORK, 'good.mp4');
await ffmpeg([
  '-f', 'lavfi', '-i', 'testsrc2=size=320x570:rate=30:duration=3',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', GOOD,
]);

// Entirely black video with audio.
const BLACK = path.join(WORK, 'black.mp4');
await ffmpeg([
  '-f', 'lavfi', '-i', 'color=c=black:size=320x570:rate=30:duration=3',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', BLACK,
]);

// Good visuals but a 1.6s black hole in the middle, built by concat.
const BLACK_HOLE = path.join(WORK, 'black-hole.mp4');
{
  const part = (name, videoSource, seconds) => ffmpeg([
    '-f', 'lavfi', '-i', videoSource,
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
    path.join(WORK, name),
  ]);
  await part('bh-1.mp4', 'testsrc2=size=320x570:rate=30:duration=0.8', 0.8);
  await part('bh-2.mp4', 'color=black:size=320x570:rate=30:duration=1.6', 1.6);
  await part('bh-3.mp4', 'testsrc2=size=320x570:rate=30:duration=0.8', 0.8);
  await writeFile(path.join(WORK, 'bh-list.txt'), [
    "file 'bh-1.mp4'", "file 'bh-2.mp4'", "file 'bh-3.mp4'",
  ].join('\n'));
  await ffmpeg([
    '-f', 'concat', '-safe', '0', '-i', path.join(WORK, 'bh-list.txt'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', BLACK_HOLE,
  ]);
}

// No audio stream.
const SILENT = path.join(WORK, 'silent.mp4');
await ffmpeg([
  '-f', 'lavfi', '-i', 'testsrc2=size=320x570:rate=30:duration=3',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', SILENT,
]);

test('probeRenderedVideo reports streams, dimensions and duration', async () => {
  const report = await probeRenderedVideo(GOOD);
  assert.equal(report.width, 320);
  assert.equal(report.height, 570);
  assert.equal(report.videoCodec, 'h264');
  assert.equal(report.audioCodec, 'aac');
  assert.equal(report.hasAudioStream, true);
  assert.equal(report.fps, 30);
  assert.ok(Math.abs(report.durationSeconds - 3) < 0.3, `duration ~3s, got ${report.durationSeconds}`);
  assert.ok(report.bytes > 10_000);
});

test('validateRenderedVideo accepts a normal video and returns the report', async () => {
  const report = await validateRenderedVideo(GOOD, {
    width: 320, height: 570, fps: 30, expectedDurationSeconds: 3, durationToleranceSeconds: 0.5,
  });
  assert.equal(report.blackSeconds, 0);
  assert.deepEqual(report.blackRuns, []);
});

test('an entirely black video is rejected', async () => {
  await assert.rejects(
    () => validateRenderedVideo(BLACK, { width: 320, height: 570, fps: 30, minBytes: 1000 }),
    /entirely black|black run/i,
  );
});

test('a long black run mid-video is rejected', async () => {
  await assert.rejects(
    () => validateRenderedVideo(BLACK_HOLE, { width: 320, height: 570, fps: 30, minBytes: 1000, maxBlackRunSeconds: 0.75 }),
    /black run/i,
  );
});

test('short transitional black runs stay within configurable limits', async () => {
  const report = await validateRenderedVideo(BLACK_HOLE, {
    width: 320, height: 570, fps: 30, minBytes: 1000,
    maxBlackRunSeconds: 5, maxBlackFrameRatio: 0.8,
  });
  assert.ok(report.blackSeconds > 0, 'the injected black hole is detected');
});

test('missing audio stream fails when audio is required', async () => {
  await assert.rejects(
    () => validateRenderedVideo(SILENT, { width: 320, height: 570, fps: 30, minBytes: 1000, requireAudio: true }),
    /no audio stream/i,
  );
  // Explicitly audio-free validation passes.
  const report = await validateRenderedVideo(SILENT, { width: 320, height: 570, fps: 30, minBytes: 1000, requireAudio: false });
  assert.equal(report.hasAudioStream, false);
});

test('dimension and frame-rate mismatches fail with clear errors', async () => {
  await assert.rejects(
    () => validateRenderedVideo(GOOD, { width: 1080, height: 1920 }),
    /width 320 does not match/,
  );
  await assert.rejects(
    () => validateRenderedVideo(GOOD, { fps: 60 }),
    /FPS/,
  );
});

test('duration drift beyond the tolerance fails', async () => {
  await assert.rejects(
    () => validateRenderedVideo(GOOD, { expectedDurationSeconds: 30, durationToleranceSeconds: 1 }),
    /drift/,
  );
});

test('tiny or missing files fail cleanly', async () => {
  const tiny = path.join(WORK, 'tiny.mp4');
  await writeFile(tiny, Buffer.alloc(2048));
  await assert.rejects(() => validateRenderedVideo(tiny, { minBytes: 50_000 }), /small/i);
  await assert.rejects(() => validateRenderedVideo(path.join(WORK, 'nope.mp4')), /missing/i);
});

test('renderChecksFor maps orientations to SBA dimensions', () => {
  assert.deepEqual(
    { width: renderChecksFor({ orientation: '9:16' }).width, height: renderChecksFor({ orientation: '9:16' }).height },
    { width: 1080, height: 1920 },
  );
  assert.deepEqual(
    { width: renderChecksFor({ orientation: '16:9' }).width, height: renderChecksFor({ orientation: '16:9' }).height },
    { width: 1920, height: 1080 },
  );
  assert.deepEqual(
    { width: renderChecksFor({ orientation: '1:1' }).width, height: renderChecksFor({ orientation: '1:1' }).height },
    { width: 1080, height: 1080 },
  );
  assert.equal(renderChecksFor({ orientation: '9:16', fps: 30, expectedDurationSeconds: 42 }).expectedDurationSeconds, 42);
});
