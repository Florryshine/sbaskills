// Template Studio — topic-to-video assembly.
//
// Pure-ish production helpers used by the queue worker (and tests): normalize
// each rendered template clip to the shared output shape (orientation-aware,
// extended to the measured narration length by cloning its last frame), concat
// the storyboard, mix narration + music, and validate the final MP4 with the
// shared output gate. The clip renderer is injectable so the whole pipeline
// can be tested locally with real ffmpeg and stub clips.

import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const execFileAsync = promisify(execFile);

export const TOPIC_VIDEO_FPS = 30;
export const TOPIC_VIDEO_DIMS = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
};

function ffprobeJson(file) {
  const result = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8', timeout: 30000 });
  if (result.error || result.status !== 0) throw new Error('ffprobe failed: ' + (result.error?.message || result.stderr || result.status));
  return JSON.parse(result.stdout);
}

export async function mediaDuration(file) {
  const data = ffprobeJson(file);
  const duration = Number(data.format?.duration || data.streams?.[0]?.duration || 0);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`No readable duration for ${path.basename(file)}.`);
  return duration;
}

/**
 * Normalize one template clip to the target output: exact dimensions for the
 * requested orientation (16:9 gets the blurred-fill treatment — the templates
 * are natively 9:16), 30 FPS, H.264, and extended to `targetSeconds` by
 * cloning the final frame when narration runs longer than the clip.
 */
export async function normalizeClip({ input, output, orientation = '9:16', targetSeconds }) {
  const dims = TOPIC_VIDEO_DIMS[orientation] || TOPIC_VIDEO_DIMS['9:16'];
  const clipSeconds = await mediaDuration(input);
  const holdSeconds = Math.max(0, Number((targetSeconds - clipSeconds).toFixed(3)));
  const tpad = holdSeconds > 0.01 ? `,tpad=stop_mode=clone:stop_duration=${holdSeconds.toFixed(3)}` : '';
  const fps = TOPIC_VIDEO_FPS;
  let filter;
  if (orientation === '16:9') {
    // Templates are natively 9:16; landscape output centres the clip over a
    // blurred, full-bleed copy of itself.
    filter = [
      '[0:v]split=2[bgsrc][fgsrc]',
      `[bgsrc]scale=${dims.width}:${dims.height}:force_original_aspect_ratio=increase,crop=${dims.width}:${dims.height},boxblur=24:2[bg]`,
      `[fgsrc]scale=-2:${dims.height}[fg]`,
      `[bg][fg]overlay=(W-w)/2:(H-h)/2${tpad},fps=${fps}[v]`,
    ].join(';');
  } else if (orientation === '1:1') {
    filter = `crop=min(iw\\,ih):min(iw\\,ih),scale=${dims.width}:${dims.height},fps=${fps}${tpad}[v]`;
  } else {
    filter = `scale=${dims.width}:${dims.height}:flags=lanczos,fps=${fps}${tpad}[v]`;
  }
  await execFileAsync('ffmpeg', [
    '-y', '-v', 'error', '-i', input,
    '-filter_complex', filter, '-map', '[v]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', output,
  ], { timeout: 300000, maxBuffer: 16 * 1024 * 1024 });
  return { output, clipSeconds, holdSeconds };
}

/** Concat audio files (WAV/PCM) into one track, resampling to 48 kHz stereo. */
export async function concatAudio(files, output) {
  if (!files.length) throw new Error('concatAudio requires at least one file.');
  const { writeFile } = await import('node:fs/promises');
  const listFile = output + '.list.txt';
  await writeFile(listFile, files.map((f) => `file '${f}'`).join('\n') + '\n');
  await execFileAsync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
    '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', output,
  ], { timeout: 300000, maxBuffer: 16 * 1024 * 1024 });
  return output;
}

/** Concat normalized clips (same codec/dims/fps) into the silent storyboard. */
export async function concatClips(clips, output) {
  if (!clips.length) throw new Error('concatClips requires at least one clip.');
  const { writeFile } = await import('node:fs/promises');
  const listFile = output + '.clips.txt';
  await writeFile(listFile, clips.map((f) => `file '${f}'`).join('\n') + '\n');
  await execFileAsync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-r', String(TOPIC_VIDEO_FPS), output,
  ], { timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
  return output;
}

/** Mix narration with a music bed (music ducked low), writing an AAC track. */
export async function mixAudio({ narration, music, output, musicVolume = 0.16, totalSeconds }) {
  const args = ['-y', '-v', 'error', '-i', narration];
  const filters = ['[0:a]volume=1.0[narr]'];
  const labels = ['[narr]'];
  if (music) {
    args.push('-stream_loop', '-1', '-i', music);
    filters.push(`[1:a]volume=${musicVolume}[music]`);
    labels.push('[music]');
  }
  filters.push(labels.join('') + `amix=inputs=${labels.length}:duration=first:dropout_transition=2:normalize=0,alimiter=limit=0.95[mix]`);
  args.push('-filter_complex', filters.join(';'), '-map', '[mix]',
    '-t', String(totalSeconds), '-c:a', 'aac', '-b:a', '192k', output);
  await execFileAsync('ffmpeg', args, { timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
  return output;
}

/** Mux the silent storyboard with the mixed soundtrack. */
export async function muxFinal({ video, audio, output, totalSeconds }) {
  await execFileAsync('ffmpeg', [
    '-y', '-v', 'error', '-i', video, '-i', audio,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy', '-c:a', 'copy',
    '-t', String(totalSeconds), '-movflags', '+faststart', output,
  ], { timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
  return output;
}

/**
 * Assemble the full topic video from per-scene inputs.
 *   clipRenderer(scene) => Promise<{ path }> — the original template render
 *   narrationFiles: [{ path, seconds }] aligned with scenes
 *   musicBuffer: WAV buffer for the music bed (or null)
 * Returns { video, durationSeconds } after validating the final MP4.
 */
export async function assembleTopicVideo({
  scenes, clipRenderer, narrationFiles, musicBuffer,
  orientation = '9:16', workDir, validate, onStage = async () => {},
}) {
  const { mkdir, writeFile, readFile } = await import('node:fs/promises');
  const dims = TOPIC_VIDEO_DIMS[orientation] || TOPIC_VIDEO_DIMS['9:16'];
  await mkdir(workDir, { recursive: true });

  const normalizedClips = [];
  const sceneDurations = [];
  for (let index = 0; index < scenes.length; index++) {
    const scene = scenes[index];
    const narration = narrationFiles[index];
    const targetSeconds = Math.max(2.2, Number(narration?.seconds) || scene.estimatedSeconds || 4.2);
    sceneDurations.push(Number(targetSeconds.toFixed(3)));
    await onStage('rendering_scenes', index, scenes.length, scene);
    const rendered = await clipRenderer(scene, index);
    const normalized = path.join(workDir, `clip-${String(index).padStart(3, '0')}.mp4`);
    await normalizeClip({ input: rendered.path, output: normalized, orientation, targetSeconds });
    normalizedClips.push(normalized);
  }
  const totalSeconds = Number(sceneDurations.reduce((a, b) => a + b, 0).toFixed(3));

  await onStage('composing', scenes.length, scenes.length, null);
  const storyboard = path.join(workDir, 'storyboard.mp4');
  await concatClips(normalizedClips, storyboard);

  const narrationTrack = path.join(workDir, 'narration.wav');
  await concatAudio(narrationFiles.map((n) => n.path), narrationTrack);

  let musicFile = null;
  if (musicBuffer) {
    musicFile = path.join(workDir, 'music.wav');
    await writeFile(musicFile, musicBuffer);
  }
  const mixed = path.join(workDir, 'mix.m4a');
  await mixAudio({ narration: narrationTrack, music: musicFile, output: mixed, totalSeconds });

  const final = path.join(workDir, 'final.mp4');
  await muxFinal({ video: storyboard, audio: mixed, output: final, totalSeconds });

  if (validate) {
    await validate(final, { dims, totalSeconds });
  }
  const buffer = await readFile(final);
  return { video: final, durationSeconds: totalSeconds, buffer, dims };
}
