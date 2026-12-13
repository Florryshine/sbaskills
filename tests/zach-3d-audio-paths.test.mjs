import test from 'node:test';
import assert from 'node:assert/strict';
import { getZachSceneAudioFilenames } from '../lib/zach-3d/audio-paths.mjs';

test('Zach TTS WAV input is normalized to a different output file', () => {
  const paths = getZachSceneAudioFilenames(0, 'wav');
  assert.equal(paths.sourceFileName, 'scene-0-source.wav');
  assert.equal(paths.wavFileName, 'scene-0-normalized.wav');
  assert.notEqual(paths.sourceFileName, paths.wavFileName);
});

test('Zach TTS compressed input also gets a distinct normalized WAV output', () => {
  const paths = getZachSceneAudioFilenames(3, '.mp3');
  assert.equal(paths.sourceFileName, 'scene-3-source.mp3');
  assert.equal(paths.wavFileName, 'scene-3-normalized.wav');
  assert.notEqual(paths.sourceFileName, paths.wavFileName);
});

test('unsafe or empty TTS extensions fall back to a safe WAV source extension', () => {
  assert.equal(getZachSceneAudioFilenames(1, '../').sourceFileName, 'scene-1-source.wav');
  assert.equal(getZachSceneAudioFilenames(2, '').sourceFileName, 'scene-2-source.wav');
});
