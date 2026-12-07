import test from 'node:test';
import assert from 'node:assert/strict';

process.env.GEMINI_API_KEY = 'test-key';
delete process.env.TTS_PROVIDER;
const { synthesizeLine } = await import('../lib/podcastTTS.js');

const pcm = Buffer.alloc(4000, 3).toString('base64');
const realFetch = globalThis.fetch;
const calls = [];
function mockFetch(handler) { globalThis.fetch = async (url, opts) => { calls.push(String(url)); return handler(String(url), opts); }; }
const json = (status, body) => ({ ok: status < 400, status, json: async () => body, headers: { get: () => 'audio/mpeg' }, arrayBuffer: async () => Buffer.alloc(3000, 1).buffer });

test('falls back to documented generateContent when Interactions endpoint rejects the model', async () => {
  calls.length = 0;
  mockFetch((url) => url.includes('/interactions')
    ? json(404, { error: { message: 'model not found' } })
    : json(200, { candidates: [{ content: { parts: [{ inlineData: { data: pcm, mimeType: 'audio/L16;codec=pcm;rate=24000' } }] } }] }));
  const audio = await synthesizeLine('Hello class', 'host_a');
  assert.equal(audio.mimeType, 'audio/wav');
  assert.equal(audio.toString('ascii', 0, 4), 'RIFF');
  assert.ok(calls.some((u) => u.includes('gemini-2.5-flash-preview-tts:generateContent')));
});

test('empty input is rejected before any network call', async () => {
  calls.length = 0; mockFetch(() => json(500, {}));
  await assert.rejects(synthesizeLine('   ', 'host_a'), /empty/);
  assert.equal(calls.length, 0);
});

test('when every provider fails synthesizeLine throws (callers must not mark success)', async () => {
  mockFetch(() => json(500, { error: { message: 'down' } }));
  await assert.rejects(synthesizeLine('Hello', 'host_a'));
});

test.after(() => { globalThis.fetch = realFetch; });
