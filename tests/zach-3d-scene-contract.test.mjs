import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateNarrationDuration,
  validateZachGenerationRequest,
  validateZachScenePlan,
} from '../lib/zach-3d/scene-contract.mjs';

const validPlan = () => ({
  version: 1,
  title: 'Ten times stronger',
  durationSeconds: 30,
  aspectRatio: '9:16',
  fps: 30,
  characters: [
    { id: 'alex', appearance: { gender: 'male', skinTone: 'medium', hair: 'short', outfit: 'shirt' }, voiceId: 'host_a' },
    { id: 'maya', appearance: { gender: 'female', skinTone: 'dark', hair: 'braids', outfit: 'jacket' }, voiceId: 'host_b' },
  ],
  assets: [{ id: 'car', type: 'prop', asset: 'car-sedan' }, { id: 'street', type: 'environment', asset: 'city-street' }],
  scenes: [
    {
      id: 'scene-1', start: 0, end: 15, narration: 'Alex discovers his strength.',
      characters: ['alex', 'maya'], environment: 'street', props: ['car'],
      actions: [{ characterId: 'alex', type: 'lift', targetId: 'car', start: 2, end: 10 }],
      camera: { position: [0, 2, 6], lookAt: [0, 1, 0], movement: 'push-in' },
      lighting: 'daylight', effects: [], captions: [{ text: 'TEN TIMES STRONGER', start: 1, end: 3 }],
      soundEffects: [], transition: 'cut',
    },
    {
      id: 'scene-2', start: 15, end: 30, narration: 'But control is another matter.',
      characters: ['alex', 'maya'], environment: 'street', props: ['car'],
      actions: [{ characterId: 'maya', type: 'point', targetId: 'alex', start: 16, end: 20 }],
      camera: { position: [2, 2, 6], lookAt: [0, 1, 0], movement: 'orbit' },
      lighting: 'daylight', effects: [], captions: [{ text: 'CONTROL MATTERS', start: 17, end: 20 }],
      soundEffects: [], transition: 'whip',
    },
  ],
});

test('accepts a complete, internally consistent Zach scene plan', () => {
  const result = validateZachScenePlan(validPlan());
  assert.equal(result.scenes.length, 2);
  assert.equal(result.characters.length, 2);
  assert.equal(result.durationSeconds, 30);
});

test('rejects scene references to characters that are not registered', () => {
  const plan = validPlan();
  plan.scenes[0].characters.push('unknown-person');
  assert.throws(() => validateZachScenePlan(plan), /unknown character/i);
});

test('rejects actions outside the supported deterministic action vocabulary', () => {
  const plan = validPlan();
  plan.scenes[0].actions[0].type = 'execute-javascript';
  assert.throws(() => validateZachScenePlan(plan), /unsupported action/i);
});

test('rejects non-contiguous, reversed, and out-of-range scene timing', () => {
  const plan = validPlan();
  plan.scenes[1].start = 14;
  assert.throws(() => validateZachScenePlan(plan), /overlap|contiguous/i);
  const reversed = validPlan();
  reversed.scenes[0].end = -1;
  assert.throws(() => validateZachScenePlan(reversed), /time|duration/i);
});

test('rejects captions and actions that escape their scene boundaries', () => {
  const plan = validPlan();
  plan.scenes[0].captions[0].end = 16;
  assert.throws(() => validateZachScenePlan(plan), /caption.*scene|scene.*caption/i);
});

test('estimates narration duration from words and a bounded speech rate', () => {
  assert.equal(estimateNarrationDuration('one two three four five', 60), 5);
  assert.equal(estimateNarrationDuration('one two three four five', 120), 2.5);
  assert.throws(() => estimateNarrationDuration('words', 0), /speech rate/i);
});

test('validates generation settings without silently stretching narration', () => {
  assert.deepEqual(validateZachGenerationRequest({
    topic: 'What if humans became ten times stronger?',
    durationSeconds: 60,
    aspectRatio: '9:16',
    resolution: '1080p',
    fps: 30,
    speechRateWpm: 150,
  }).durationSeconds, 60);
  assert.throws(() => validateZachGenerationRequest({ topic: '  ' }), /topic/i);
  assert.throws(() => validateZachGenerationRequest({ topic: 'test', durationSeconds: 47 }), /duration/i);
});

test('accepts registered procedural sound and visual effects and rejects unsafe cues', () => {
  const plan = validPlan();
  plan.scenes[0].soundEffects.push({ type: 'whoosh', at: 4, volume: 0.5, targetId: 'car' });
  plan.scenes[0].effects.push({ type: 'sparks', start: 4, end: 6, targetId: 'car', position: [0, 1, 0], color: '#ff8844' });
  assert.equal(validateZachScenePlan(plan).scenes[0].soundEffects.length, 1);
  const invalid = validPlan();
  invalid.scenes[0].soundEffects.push({ type: 'download-file', at: 4 });
  assert.throws(() => validateZachScenePlan(invalid), /unsupported sound effect/i);
});

test('rejects unsupported camera commands instead of silently executing them', () => {
  const plan = validPlan();
  plan.scenes[0].camera.movement = 'run-arbitrary-code';
  assert.throws(() => validateZachScenePlan(plan), /camera movement/i);
});

test('validates supported visual mood presets', () => {
  const request = validateZachGenerationRequest({ topic: 'Explain gravity', visualStyle: 'dramatic' });
  assert.equal(request.visualStyle, 'dramatic');
  assert.throws(() => validateZachGenerationRequest({ topic: 'Explain gravity', visualStyle: 'photorealistic-api' }), /visual style/i);
});

test('accepts each supported content input mode', () => {
  for (const inputMode of ['topic', 'question', 'story', 'script', 'explanation']) {
    assert.equal(validateZachGenerationRequest({ topic: 'A source text', inputMode }).inputMode, inputMode);
  }
  assert.throws(() => validateZachGenerationRequest({ topic: 'A source text', inputMode: 'raw-code' }), /input mode/i);
});

test('validates per-character voice IDs and scene speaker references', () => {
  const plan = validPlan();
  plan.version = 2; plan.productionType = 'story';
  plan.characters[0].voiceId = 'host_f';
  plan.characters[0].appearance.outfit = 'dress';
  plan.characters[0].appearance.faceShape = 'round';
  plan.scenes[0].speakerId = 'alex';
  assert.equal(validateZachScenePlan(plan).scenes[0].speakerId, 'alex');
  assert.equal(validateZachScenePlan(plan).characters[0].voiceId, 'host_f');
  assert.equal(validateZachScenePlan(plan).characters[0].appearance.faceShape, 'round');
  const invalid = validPlan();
  invalid.characters[0].voiceId = 'celebrity-voice-api';
  assert.throws(() => validateZachScenePlan(invalid), /voiceId/i);
});

test('v2 scene plan supports multiple character dialogue lines in one continuous scene',()=>{
 const plan=validPlan();
 plan.version=2; plan.productionType='story';
 plan.scenes[0].narration='Are you okay? I am fine.';
 plan.scenes[0].dialogue=[
  {characterId:'alex',text:'Are you okay?',emotion:'curious'},
  {characterId:'maya',text:'I am fine.',emotion:'calm'},
 ];
 plan.scenes[0].actions=[
  {characterId:'alex',type:'talk',start:1,end:2},
  {characterId:'maya',type:'talk',start:2,end:3},
 ];
 assert.equal(validateZachScenePlan(plan).scenes[0].dialogue.length,2);
 const invalid=structuredClone(plan);
 invalid.scenes[0].dialogue[1].characterId='ghost';
 assert.throws(()=>validateZachScenePlan(invalid),/non-participating character/);
});

test('v1 plans reject v2-only cast features to preserve legacy contract',()=>{
 // Wardrobe is shared between versions: the engine renders every outfit, so
 // v1 characters may wear dresses/aprons just like v2 characters.
 const dress=validPlan(); dress.characters[0].appearance.outfit='dress';
 assert.doesNotThrow(()=>validateZachScenePlan(dress));
 const face=validPlan(); face.characters[0].appearance.faceShape='round';
 assert.throws(()=>validateZachScenePlan(face),/unsupported faceShape for scene-plan v1/);
 const voice=validPlan(); voice.characters[0].voiceId='host_f';
 assert.throws(()=>validateZachScenePlan(voice),/voiceId is unsupported for scene-plan v1/);
});

test('v1 plans reject v2-only lighting presets',()=>{
 const plan=validPlan(); plan.scenes[0].lighting='space';
 assert.throws(()=>validateZachScenePlan(plan),/unsupported lighting for scene-plan v1/);
});
