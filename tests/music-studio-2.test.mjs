import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Music Studio 2 has its own admin-only route and client', () => {
  const route = read('../app/admin/music-studio-2/page.tsx');
  const client = read('../components/studio/MusicStudio2Client.tsx');
  assert.match(route, /require|auth\.getUser/);
  assert.match(route, /profile\?\.role !== 'admin'/);
  assert.match(route, /MusicStudio2Client/);
  assert.match(client, /SBA Music Studio 2/);
});

test('admin navigation exposes both studios without replacing Music Learning Video', () => {
  const sidebar = read('../components/AdminSidebar.js');
  assert.match(sidebar, /href: '\/admin\/music-studio', label: 'Music Learning Video'/);
  assert.match(sidebar, /href: '\/admin\/music-studio-2', label: 'Music Studio 2'/);
  const learningRoute = read('../app/admin/music-studio/page.tsx');
  assert.match(learningRoute, /MusicStudioClient/);
});

test('Music Studio 2 exposes beat library, advanced arrangement and audio production', () => {
  const client = read('../components/studio/MusicStudio2Client.tsx');
  assert.match(client, /BeatLibrary/);
  assert.match(client, /AdvancedArrangementPanel/);
  assert.match(client, /AudioProductionPanel/);
  assert.match(client, /generationMode/);
  assert.match(client, /neuralEnabled/);
  assert.match(client, /timeline_verification/);
  assert.match(client, /Audio \/ lyric timing check/);
  assert.match(client, /\/api\/admin\/music-studio\/jobs/);
  const beats = read('../components/studio/BeatLibrary.tsx');
  assert.match(beats, /\/api\/admin\/music-studio\/beats/);
  assert.match(beats, /licenseType/);
});

test('section regeneration is admin-protected and preserves the original section on invalid output', () => {
  const route = read('../app/api/admin/music-studio/section-regenerate/route.ts');
  assert.match(route, /requireAdminApi/);
  assert.match(route, /lines\.length !== section\.lines\.length/);
  assert.match(route, /No changes were made|original lyrics were kept unchanged/);
});

test('audio production remains on the existing durable CPU worker and exports masters plus stems', () => {
  const worker = read('../local-video-renderer/music-audio-production-worker.js');
  const workflow = read('../.github/workflows/music-audio-production.yml');
  assert.match(worker, /p_worker_pool:\s*'cpu_audio'/);
  assert.match(worker, /music-audio-production/);
  assert.match(worker, /audio_stems/);
  assert.match(workflow, /repository_dispatch/);
  assert.match(workflow, /music-audio-production-job/);
});
