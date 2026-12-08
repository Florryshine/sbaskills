/**
 * Mixer — renders the complete song (vocals + instrumental) offline.
 *
 * Everything runs in an OfflineAudioContext, so a full 60-90 second song is
 * rendered many times faster than realtime, entirely in the browser, with
 * client-side instrumental rendering; only optional voice syllables are fetched from the configured TTS API.
 */
import type { SongSpec, Timeline } from './types';
import { buildArrangement } from './arranger';
import { playInstrumentEvent } from './instruments';
import { singTimeline } from './singer';
import { singViaTts, apiTtsProvider, remoteTtsProvider } from './tts';
import { makeImpulseResponse } from './dsp';

export interface MixOptions {
  intensity: number;
  ttsUrl?: string;
  narration?: boolean;
  onProgress?: (msg: string, percent: number) => void;
}

export interface MixResult {
  buffer: AudioBuffer;
  usedTts: boolean;
  ttsError?: string;
}

export async function renderSong(
  spec: SongSpec,
  timeline: Timeline,
  opts: MixOptions,
): Promise<MixResult> {
  const sampleRate = 44100;
  const tail = 1.6;
  const totalSec = timeline.durationSec + tail;
  const OfflineCtor: typeof OfflineAudioContext =
    (window as unknown as { OfflineAudioContext: typeof OfflineAudioContext }).OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  const ctx = new OfflineCtor(2, Math.ceil(totalSec * sampleRate), sampleRate);

  /* ---- bus architecture ---- */
  const master = ctx.createGain();
  master.gain.value = 0.9;
  const masterComp = ctx.createDynamicsCompressor();
  masterComp.threshold.value = -10;
  masterComp.knee.value = 12;
  masterComp.ratio.value = 3.5;
  masterComp.attack.value = 0.008;
  masterComp.release.value = 0.18;
  master.connect(masterComp);

  // gentle limiter for safety (single path: comp -> limiter -> destination)
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const x = (i / 1023) * 2 - 1;
    curve[i] = Math.tanh(x * 1.4) / Math.tanh(1.4);
  }
  shaper.curve = curve;
  masterComp.connect(shaper).connect(ctx.destination);

  /* instrumental bus */
  const instBus = ctx.createGain();
  // Leave headroom for the spoken teacher track; music remains clearly audible
  // underneath narration instead of masking the words.
  instBus.gain.value = opts.narration === false ? 0.44 + 0.16 * opts.intensity : 0.30 + 0.08 * opts.intensity;
  const instComp = ctx.createDynamicsCompressor();
  instComp.threshold.value = -16;
  instComp.ratio.value = 4;
  instComp.attack.value = 0.006;
  instComp.release.value = 0.15;
  instBus.connect(instComp).connect(master);

  /* vocal bus with EQ, delay and reverb sends */
  const vocalBus = ctx.createGain();
  vocalBus.gain.value = 1.75;
  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass'; hpf.frequency.value = 100;
  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking'; presence.frequency.value = 3000;
  presence.Q.value = 1; presence.gain.value = 2.5;
  const vComp = ctx.createDynamicsCompressor();
  vComp.threshold.value = -18;
  vComp.ratio.value = 3;
  vComp.attack.value = 0.005;
  vComp.release.value = 0.12;
  vocalBus.connect(hpf).connect(presence).connect(vComp).connect(master);

  const delaySend = ctx.createGain();
  const delay = ctx.createDelay(1);
  delay.delayTime.value = (60 / spec.tempoBpm) * 0.75;
  const fb = ctx.createGain(); fb.gain.value = 0.22;
  const delayFilter = ctx.createBiquadFilter();
  delayFilter.type = 'lowpass'; delayFilter.frequency.value = 3000;
  delaySend.connect(delay).connect(delayFilter).connect(fb).connect(delay);
  delayFilter.connect(master);

  const reverbSend = ctx.createGain();
  const convolver = ctx.createConvolver();
  convolver.buffer = makeImpulseResponse(ctx, 1.7, 3);
  reverbSend.connect(convolver).connect(master);

  const vocalOut = ctx.createGain();
  vocalOut.connect(vocalBus);
  const vocalDelayTap = ctx.createGain(); vocalDelayTap.gain.value = 0.16;
  const vocalVerbTap = ctx.createGain(); vocalVerbTap.gain.value = 0.18;
  vocalOut.connect(vocalDelayTap).connect(delaySend);
  vocalOut.connect(vocalVerbTap).connect(reverbSend);

  /* ---- instrumental arrangement ---- */
  const events = buildArrangement(spec, timeline, opts.intensity);
  for (const ev of events) {
    playInstrumentEvent(ctx, instBus, ev);
  }

  /* ---- spoken educational narration ---- */
  // The lyric singer and the teacher narration are separate tracks: spoken
  // lines use natural TTS at their timeline positions and are never pitch-
  // shifted into syllables. If the voice service is unavailable, preserve the
  // song and report the missing narration instead of silently claiming it ran.
  let narrationError: string | undefined;
  if (opts.narration !== false) {
    try {
      const narrationLines = timeline.sections.flatMap((section) => section.lines)
        .filter((line) => line.text.trim().length > 0);
      if (narrationLines.length) {
        opts.onProgress?.('Preparing spoken educational narration…', 8);
        const preloaded = (window as unknown as { __SBA_MUSIC_NARRATION_BANK__?: Record<string, string> }).__SBA_MUSIC_NARRATION_BANK__;
        let bank: Record<string, string> = preloaded ?? {};
        if (!preloaded) {
          const response = await fetch('/api/admin/music-studio/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: narrationLines.map((line) => line.text), mode: 'narration', voice: 'Kore' }),
          });
          if (!response.ok) throw new Error(`Narration voice service returned HTTP ${response.status}`);
          const payload = await response.json() as { audio?: Record<string, string>; error?: string };
          bank = payload.audio ?? {};
        }
        const narrationBus = ctx.createGain();
        narrationBus.gain.value = 1.45;
        const narrationComp = ctx.createDynamicsCompressor();
        narrationComp.threshold.value = -20;
        narrationComp.ratio.value = 2.5;
        narrationBus.connect(narrationComp).connect(master);
        let scheduled = 0;
        const narrationIntervals: Array<[number, number]> = [];
        const decoded = new Map<string, AudioBuffer>();
        for (const line of narrationLines) {
          const key = line.text.trim().toLowerCase();
          const encoded = bank[key];
          if (!encoded) continue;
          let audio = decoded.get(key);
          if (!audio) {
            const binary = atob(encoded);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            audio = await ctx.decodeAudioData(bytes.buffer.slice(0) as ArrayBuffer);
            decoded.set(key, audio);
          }
          const source = ctx.createBufferSource();
          source.buffer = audio;
          const slot = Math.max(0.8, line.endSec - line.startSec);
          source.playbackRate.value = Math.min(1.35, Math.max(1, audio.duration / slot));
          source.connect(narrationBus);
          const startAt = Math.max(0, line.startSec);
          const endAt = startAt + audio.duration / source.playbackRate.value;
          source.start(startAt);
          narrationIntervals.push([startAt, endAt]);
          scheduled++;
        }
        if (!scheduled) throw new Error('The voice service returned no usable spoken narration audio.');
        // Duck the sung-vocal bus while the teacher is speaking so two voices
        // never compete for intelligibility. Merge overlaps before scheduling
        // gain automation to avoid one line prematurely restoring the singer.
        narrationIntervals.sort((a, b) => a[0] - b[0]);
        const merged: Array<[number, number]> = [];
        for (const interval of narrationIntervals) {
          const last = merged[merged.length - 1];
          if (last && interval[0] <= last[1]) last[1] = Math.max(last[1], interval[1]);
          else merged.push([...interval]);
        }
        vocalBus.gain.setValueAtTime(1.75, 0);
        for (const [startAt, endAt] of merged) {
          vocalBus.gain.setValueAtTime(0.12, startAt);
          vocalBus.gain.setValueAtTime(1.75, endAt);
        }
        if (scheduled < narrationLines.length) {
          narrationError = `Spoken narration generated for ${scheduled} of ${narrationLines.length} lyric lines.`;
        }
        opts.onProgress?.(`Spoken narration ready (${scheduled}/${narrationLines.length} lines)…`, 58);
      }
    } catch (error) {
      narrationError = error instanceof Error ? error.message : 'Spoken narration could not be generated.';
    }
  }

  /* ---- vocals ---- */
  let usedTts = false;
  let ttsError: string | undefined;
  if (spec.vocal.mode === 'tts') {
    try {
      const provider = opts.ttsUrl ? remoteTtsProvider(opts.ttsUrl) : apiTtsProvider();
      const tts = await singViaTts(ctx, vocalOut, timeline, provider, opts.onProgress);
      // Partial banks are fine: real voice audio carries the syllables it
      // covers and the synth singer fills only the gaps. The old all-or-
      // nothing rule dropped EVERY vocal when a single syllable was missing,
      // which is why songs shipped with instrumental only.
      if (tts.scheduled > 0 && tts.coverage >= 0.5) {
        usedTts = true;
        if (tts.missing.length > 0) {
          singTimeline(ctx, vocalOut, timeline, {
            only: (syl) => tts.missing.includes(syl.text.toLowerCase()),
          });
        }
        if (tts.coverage < 0.98) {
          ttsError = `${Math.round((1 - tts.coverage) * 100)}% of syllables came from the synth fallback voice`;
        }
      } else if (tts.scheduled > 0) {
        ttsError = `The voice engine returned only ${tts.scheduled}/${tts.total} syllables; using the built-in synth singer for consistency`;
      } else {
        ttsError = 'TTS engine returned no usable syllable audio; using the built-in synth fallback';
      }
    } catch (e) {
      ttsError = e instanceof Error ? e.message : 'TTS engine failed';
      opts.onProgress?.(`TTS unavailable (${ttsError}). Falling back to the built-in synth singer.`, 55);
    }
  }
  if (!usedTts) {
    singTimeline(ctx, vocalOut, timeline);
  }

  /* ---- section-aware master dynamics: duck slightly under vocals ---- */
  opts.onProgress?.('Mixing and rendering audio…', 70);
  const buffer = await ctx.startRendering();
  return { buffer, usedTts, ttsError: [ttsError, narrationError].filter(Boolean).join('; ') || undefined };
}
