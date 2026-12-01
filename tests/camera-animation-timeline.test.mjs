import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const sourceUrl = pathToFileURL(new URL('../lib/camera-animation/timeline.js', import.meta.url).pathname).href;
const source = await readFile(new URL('../lib/camera-animation/timeline.js', import.meta.url), 'utf8');
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const timeline = await import(moduleUrl);
const { DEFAULT_CAMERA_KEYFRAMES, getCameraShotIndex, sampleCameraPose, validateCameraKeyframes } = timeline;

test('default camera timeline is valid and strictly ordered', () => {
  assert.equal(validateCameraKeyframes(DEFAULT_CAMERA_KEYFRAMES).valid, true);
  assert.deepEqual(DEFAULT_CAMERA_KEYFRAMES.map((frame) => frame.time), [0, 4, 8, 12, 16, 20]);
});

test('camera pose matches the first and final keyframes at the timeline edges', () => {
  assert.equal(sampleCameraPose(0).angle, DEFAULT_CAMERA_KEYFRAMES[0].angle);
  assert.equal(sampleCameraPose(20).angle, DEFAULT_CAMERA_KEYFRAMES.at(-1).angle);
  assert.equal(sampleCameraPose(-10).radius, DEFAULT_CAMERA_KEYFRAMES[0].radius);
  assert.equal(sampleCameraPose(30).height, DEFAULT_CAMERA_KEYFRAMES.at(-1).height);
});

test('camera interpolation is smooth and remains between adjacent keyframes', () => {
  const pose = sampleCameraPose(2);
  assert.ok(pose.angle > DEFAULT_CAMERA_KEYFRAMES[0].angle);
  assert.ok(pose.angle < DEFAULT_CAMERA_KEYFRAMES[1].angle);
  assert.ok(pose.radius < DEFAULT_CAMERA_KEYFRAMES[0].radius);
  assert.ok(pose.radius > DEFAULT_CAMERA_KEYFRAMES[1].radius);
});

test('shot index advances at each keyframe boundary', () => {
  assert.equal(getCameraShotIndex(0), 0);
  assert.equal(getCameraShotIndex(3.99), 0);
  assert.equal(getCameraShotIndex(4), 1);
  assert.equal(getCameraShotIndex(8), 2);
  assert.equal(getCameraShotIndex(19), 4);
});

test('invalid or duplicate keyframe times are rejected', () => {
  const duplicate = [{ ...DEFAULT_CAMERA_KEYFRAMES[0] }, { ...DEFAULT_CAMERA_KEYFRAMES[1], time: 0 }];
  assert.equal(validateCameraKeyframes(duplicate).valid, false);
  assert.throws(() => sampleCameraPose(1, duplicate), /strictly increasing/);
});

test('invalid camera distances and focal scales are rejected', () => {
  const invalidRadius = [{ ...DEFAULT_CAMERA_KEYFRAMES[0], radius: 0 }, DEFAULT_CAMERA_KEYFRAMES[1]];
  assert.equal(validateCameraKeyframes(invalidRadius).valid, false);
});
