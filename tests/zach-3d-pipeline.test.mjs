import test from 'node:test';
import assert from 'node:assert/strict';
import { generateZachPackage, validateZachScript } from '../lib/zach-3d/pipeline.mjs';
import { validateZachGenerationRequest, normalizeZachScenePlanOutput, validateZachScenePlan } from '../lib/zach-3d/scene-contract.mjs';

const request = () => validateZachGenerationRequest({
  topic: 'What if a human suddenly became ten times stronger?',
  durationSeconds: 60,
});

const script = () => ({
  title: 'Ten Times Stronger',
  hook: 'What if your muscles suddenly became ten times stronger?',
  narration: 'Alex discovers his strength. Maya warns him to be careful.',
  beats: [
    { id: 'hook', narration: 'What if your muscles suddenly became ten times stronger?', visualIntent: 'Alex bends a steel bar by accident.' },
    { id: 'twist', narration: 'But strength without control can be dangerous.', visualIntent: 'Alex struggles to stop a rolling car.' },
  ],
  factualNotes: ['Strength does not automatically improve bones or tendons.'],
});

const plan = () => ({
  version: 1, title: 'Ten Times Stronger', durationSeconds: 60, aspectRatio: '9:16', fps: 30,
  characters: [{ id: 'alex', appearance: { gender: 'male', skinTone: 'medium', hair: 'short', outfit: 'shirt' } }],
  assets: [{ id: 'street', type: 'environment', asset: 'city-street' }],
  scenes: [{
    id: 'scene-1', start: 0, end: 60, narration: 'Alex discovers his strength. Maya warns him to be careful.',
    characters: ['alex'], environment: 'street', props: [],
    actions: [{ characterId: 'alex', type: 'walk', start: 0, end: 10 }],
    camera: { position: [0, 2, 6], lookAt: [0, 1, 0], movement: 'push-in' },
    lighting: 'daylight', effects: [], captions: [{ text: 'TEN TIMES STRONGER', start: 1, end: 4 }],
    soundEffects: [], transition: 'cut',
  }],
});

test('rejects scripts with missing narration or no visual beats', () => {
  assert.throws(() => validateZachScript({ ...script(), narration: '' }, 60), /narration/i);
  assert.throws(() => validateZachScript({ ...script(), beats: [] }, 60), /beat/i);
});

test('does not silently stretch a script far beyond the requested runtime', () => {
  const tooLong = { ...script(), narration: Array(500).fill('word').join(' ') };
  assert.throws(() => validateZachScript(tooLong, 30), /longer|duration/i);
});

test('runs script generation before scene planning and validates both outputs', async () => {
  const calls = [];
  const result = await generateZachPackage({
    request: request(),
    generateStructured: async (stage) => {
      calls.push(stage);
      return stage === 'script' ? script() : plan();
    },
  });
  assert.deepEqual(calls, ['script', 'scene-plan']);
  assert.equal(result.scenePlan.scenes.length, 1);
  assert.equal(result.script.title, result.scenePlan.title);
});

test('stops before scene planning when the generated script is invalid', async () => {
  const calls = [];
  await assert.rejects(() => generateZachPackage({
    request: request(),
    generateStructured: async stage => {
      calls.push(stage);
      return { ...script(), narration: '' };
    },
  }), /narration/i);
  assert.deepEqual(calls, ['script']);
});

test('normalizes common camera vocabulary emitted by LLMs before strict scene validation', () => {
  const raw = { ...plan(), version: '1', scenes: [{ ...plan().scenes[0], camera: { ...plan().scenes[0].camera, movement: 'dolly-in' }, lighting: 'natural', transition: 'crossfade' }] };
  const normalized = normalizeZachScenePlanOutput(raw);
  assert.equal(normalized.version, 1);
  assert.equal(normalized.scenes[0].camera.movement, 'push-in');
  assert.equal(normalized.scenes[0].lighting, 'daylight');
  assert.equal(normalized.scenes[0].transition, 'fade');
  assert.doesNotThrow(() => validateZachScenePlan(normalized));
});

test('unwraps a scenePlan wrapper returned by structured generation', () => {
  const normalized = normalizeZachScenePlanOutput({ scenePlan: plan(), provider: 'test' });
  assert.equal(normalized.title, plan().title);
  assert.equal(normalized.scenes.length, 1);
});

test('repairs a v2 scene plan at most three times then safely falls back to v1',async()=>{
 const calls=[];
 const result=await generateZachPackage({
  request:validateZachGenerationRequest({topic:'How the human body responds to extreme strength',durationSeconds:60,productionMode:true}),
  generateStructured:async stage=>{
   calls.push(stage);
   if(stage==='script') return script();
   if(stage==='scene-plan'||stage==='scene-plan-repair') return {...plan(),version:2,productionType:'abstract'};
   if(stage==='scene-plan-v1-fallback') return plan();
   throw new Error('Unexpected generation stage '+stage);
  },
 });
 assert.deepEqual(calls,['script','scene-plan','scene-plan-repair','scene-plan-repair','scene-plan-v1-fallback']);
 assert.equal(result.scenePlan.version,1);
 assert.equal(result.request.productionMode,false);
 assert.match(result.fallbackReason,/fell back/);
});
