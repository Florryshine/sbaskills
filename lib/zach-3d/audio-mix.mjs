import { buildMusicPlan } from '../motion/direction-engine.js';
import { renderMusicBed } from '../motion/audio/music.js';
import { buildSfxKit } from '../motion/audio/sfx.js';

export function buildZachAudioBed(scenePlan, totalDuration, seed = 7) {
  if (!scenePlan || !Array.isArray(scenePlan.scenes) || !Number.isFinite(totalDuration) || totalDuration < 1 || totalDuration > 480) {
    throw new TypeError('A valid Zach scene plan and measured audio duration are required.');
  }
  const scenes = scenePlan.scenes.map(scene => ({
    durationSeconds: scene.end - scene.start,
    isOutro: scene === scenePlan.scenes[scenePlan.scenes.length - 1],
  }));
  const musicPlan = buildMusicPlan({
    direction: { id: 'zach-3d-films', musicKit: 'cinematic' },
    scenes,
    seed: seed >>> 0,
    totalDuration,
  });
  const music = renderMusicBed({
    musicPlan,
    totalDuration,
    narrationWindows: [{ start: 0, end: totalDuration }],
    seed: seed >>> 0,
  });
  const cues = scenePlan.scenes.flatMap(scene => (scene.soundEffects || []).map(cue => ({ ...cue })));
  const kit = buildSfxKit([...new Set(cues.map(cue => cue.type))], seed >>> 0);
  const soundEffects = cues.map(cue => {
    const sound = kit[cue.type];
    if (!sound?.buffer) throw new Error('No procedural sound generator exists for ' + cue.type + '.');
    return { ...cue, buffer: sound.buffer, durationSeconds: sound.durationSeconds };
  });
  return { musicBuffer: music.wav, musicDurationSeconds: music.durationSeconds, soundEffects };
}
