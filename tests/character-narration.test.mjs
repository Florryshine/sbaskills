import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.SUPABASE_URL = 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
const require = createRequire(import.meta.url);
const { buildNarration } = require('../local-video-renderer/character-worker.js');

const dir = mkdtempSync(path.join(tmpdir(), 'tts-'));
function fakeWav(seconds) {
  const f = path.join(dir, `s${seconds}.wav`);
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, '-ar', '24000', '-ac', '1', f], { stdio: 'ignore' });
  const b = readFileSync(f); b.mimeType = 'audio/wav'; return b;
}
const uploads = [];
const db = { storage: { from: () => ({
  upload: async (p, buf) => { uploads.push({ p, bytes: buf.length }); return { error: null }; },
  getPublicUrl: (p) => ({ data: { publicUrl: `https://sb.example/${p}` } }),
}) } };
const tts = (impl) => ({ synthesizeLine: impl, getAudioExtension: () => 'wav' });
const mkProject = () => ({ scenes: [
  { id: 's1', duration: 2, narration: 'Short line.' },
  { id: 's2', duration: 3 },
  { id: 's3', duration: 1, narration: 'A much longer line than the scene allows.' },
] });

test('builds one aligned track and lengthens scenes shorter than their speech', async () => {
  const project = mkProject();
  let n = 0;
  const out = await buildNarration({ id: 'job1' }, project, { supabase: db, tts: tts(async () => fakeWav(++n === 1 ? 1 : 4)) });
  assert.match(out.audioSrc, /character\/job1\/narration\.mp3$/);
  assert.equal(project.scenes[0].duration, 2);            // speech 1s fits in 2s
  assert.ok(project.scenes[2].duration >= 4.5);           // speech 4s forces the 1s scene to grow
  const expected = project.scenes.reduce((a, s) => a + s.duration, 0);
  assert.ok(Math.abs(out.durationSeconds - expected) < 0.6, `track ${out.durationSeconds}s vs timeline ${expected}s`);
  assert.equal(uploads.at(-1).p, 'character/job1/narration.mp3');
});

test('a project with no narration text stays silent (legitimate)', async () => {
  const out = await buildNarration({ id: 'j' }, { scenes: [{ id: 'a', duration: 2 }] }, { supabase: db, tts: tts(async () => { throw new Error('should not be called'); }) });
  assert.equal(out, null);
});

test('TTS failure fails the job instead of producing a silent video', async () => {
  await assert.rejects(
    buildNarration({ id: 'j2' }, mkProject(), { supabase: db, tts: tts(async () => { throw new Error('quota'); }) }),
    /Narration failed for scene 1 after 3 attempts/,
  );
});
