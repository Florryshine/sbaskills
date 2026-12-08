import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STORY_PROJECT, normalizeStoryProject, storyDurationInFrames } from '../lib/story-animation/schema.mjs';

test('normalizes a valid project and preserves supported scene direction',()=>{
  const project=normalizeStoryProject(DEFAULT_STORY_PROJECT);
  assert.equal(project.scenes.length,5);
  assert.equal(project.scenes[3].action,'grow');
  assert.equal(project.orientation,'9:16');
});

test('rejects unsafe values and clamps duration and scene count',()=>{
  const project=normalizeStoryProject({orientation:'wide',theme:{accent:'red'},scenes:[{duration:999,action:'execute',caption:'x'}]});
  assert.equal(project.orientation,'9:16');
  assert.equal(project.theme.accent,'#f6c945');
  assert.equal(project.scenes[0].duration,20);
  assert.equal(project.scenes[0].action,'idle');
});

test('calculates timeline duration in frames',()=>{
  assert.equal(storyDurationInFrames(DEFAULT_STORY_PROJECT),600);
});
