import { generateSong, applySettings } from './pipeline';
import { buildTimeline } from './arranger';
import { finalizeMelody, validateSpec } from './melody';
import { drawFrame } from './typography';
import { audioBufferToWav } from './dsp';
import type { SongSpec, StudioSettings, Timeline } from './types';

declare global {
  interface Window {
    __SBA_MUSIC_JOB__?: { spec: SongSpec; settings: StudioSettings; generatedAudioDurationSec?: number | null };
    __SBA_MUSIC_TTS_BANK__?: Record<string, string>;
    __SBA_MUSIC_RESULT__?: { timeline: Timeline; wavBase64: string; usedTts: boolean; warnings: string[]; frameCount: number; width: number; height: number; fps: number };
    __SBA_MUSIC_RENDER__?: () => Promise<{ durationSec: number; frameCount: number; width: number; height: number; fps: number; usedTts: boolean; warnings: string[]; wavBase64Length: number }>;
    __SBA_MUSIC_RENDER_BATCH__?: (start: number, count: number) => string[];
  }
}

window.__SBA_MUSIC_RENDER__ = async () => {
  const job = window.__SBA_MUSIC_JOB__;
  if (!job) throw new Error('Missing music render payload.');
  const settings = { ...job.settings };

  let timeline: Timeline;
  let wavBase64 = '';
  let usedTts = false;
  let warnings: string[] = [];
  let durationSec: number;

  if (typeof job.generatedAudioDurationSec === 'number' && job.generatedAudioDurationSec > 0) {
    // Neural audio was generated on the GPU. Build the same SBA lyric timeline
    // for visuals, but do not synthesize a second/procedural audio track.
    const finalized = finalizeMelody(applySettings(job.spec, settings));
    timeline = buildTimeline(finalized);
    warnings = validateSpec(finalized);
    durationSec = job.generatedAudioDurationSec;
  } else {
    const result = await generateSong(job.spec, {
      settings,
      onProgress: (message, percent) => console.log('SBA_MUSIC_PROGRESS:' + JSON.stringify({ message, percent })),
    });
    timeline = result.timeline;
    warnings = result.warnings;
    usedTts = result.usedTts;
    durationSec = result.timeline.durationSec;
    const wav = audioBufferToWav(result.audio);
    const wavBytes = new Uint8Array(await wav.arrayBuffer());
    let binary = '';
    const stride = 0x8000;
    for (let i = 0; i < wavBytes.length; i += stride) binary += String.fromCharCode(...wavBytes.subarray(i, i + stride));
    wavBase64 = btoa(binary);
  }

  const sizes: Record<string, [number, number]> = {
    '9:16': [720, 1280], '1:1': [1080, 1080], '16:9': [1280, 720],
  };
  const [width, height] = sizes[settings.aspect] ?? sizes['9:16'];
  const fps = 30;
  const frameCount = Math.ceil((durationSec + 1.6) * fps);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Could not create video canvas.');
  window.__SBA_MUSIC_RESULT__ = {
    timeline, wavBase64, usedTts, warnings, frameCount, width, height, fps,
  };
  window.__SBA_MUSIC_RENDER_BATCH__ = (start, count) => {
    const frames: string[] = [];
    for (let i = start; i < Math.min(frameCount, start + count); i++) {
      const t = i / fps;
      drawFrame(ctx, width, height, Math.min(t, timeline.durationSec + 1.5), timeline, {
        typography: settings.typography, background: settings.background,
      });
      frames.push(canvas.toDataURL('image/jpeg', 0.88).split(',')[1]);
    }
    return frames;
  };
  return {
    durationSec, frameCount, width, height, fps, usedTts, warnings,
    wavBase64Length: wavBase64.length,
  };
};
