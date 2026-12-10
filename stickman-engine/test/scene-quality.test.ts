import { describe, expect, it } from 'bun:test';
import { compile } from '../src/scene/compiler';
import { validateSceneScript } from '../src/scene/validate';
import { STYLES } from '../src/rig/character';
import { pushStream } from '../src/motion/actions';
import { makeWalk } from '../src/motion/walk';

const baseScript = {
  title: 'A Solo Demonstration',
  environment: { type: 'classroom', seed: 1 },
  cast: {
    ben: { style: 'ben' },
    maya: { style: 'maya' },
    prof: { style: 'prof' },
  },
  scenes: [{
    id: 's1',
    duration: 4.5,
    cast: { ben: { x: -180, facing: 1 } },
    actions: [{ char: 'ben', do: 'walk', from: -180, to: 180, speed: 150 }],
    dialogue: [{ who: 'narr', text: 'One character is enough to demonstrate the idea.' }],
  }],
};

describe('Stickman scene staging', () => {
  it('allows a solo character even when the reusable cast contains several characters', () => {
    expect(validateSceneScript(baseScript)).toEqual([]);
    const timeline = compile(baseScript as any, {});
    expect(timeline.characters.map((character) => character.id)).toEqual(['ben']);
  });

  it('accepts a scene with several characters when the story needs them', () => {
    const script = structuredClone(baseScript);
    script.scenes[0].cast = {
      ben: { x: -180, facing: 1 },
      maya: { x: 0, facing: -1 },
      prof: { x: 180, facing: -1 },
    };
    expect(validateSceneScript(script)).toEqual([]);
    const timeline = compile(script as any, {});
    expect(timeline.characters.map((character) => character.id).sort()).toEqual(['ben', 'maya', 'prof']);
  });

  it('rejects unreasonable cast sizes without imposing a two-character requirement', () => {
    const script = structuredClone(baseScript);
    for (let i = 0; i < 22; i++) script.cast[`extra${i}`] = { style: 'prof' };
    expect(validateSceneScript(script).some((problem) => problem.includes('at most 24 reusable characters'))).toBe(true);
  });
});

describe('Stickman push posture', () => {
  it('starts and finishes upright instead of holding a deep forward bend', () => {
    const result = pushStream({
      style: STYLES.ben,
      startFrame: 0,
      frames: 60,
      fps: 30,
      x: 0,
      facing: 1,
      propX: 70,
      propW: 64,
      propH: 64,
      strain: true,
    });
    const leanProxy = (frame: typeof result.frames[number]) => Math.atan2(Math.abs(frame.neck[0] - frame.pel[0]), Math.abs(frame.neck[1] - frame.pel[1])) * 180 / Math.PI;
    expect(leanProxy(result.frames[0])).toBeLessThan(5);
    expect(leanProxy(result.frames[30])).toBeLessThan(20);
    expect(leanProxy(result.frames[result.frames.length - 1])).toBeLessThan(5);
  });
});


describe('Stickman locomotion quality', () => {
  const torsoLean = (frame: { neck: [number, number]; pel: [number, number] }) =>
    Math.atan2(Math.abs(frame.neck[0] - frame.pel[0]), Math.abs(frame.neck[1] - frame.pel[1])) * 180 / Math.PI;

  it('walks to the exact destination with a smooth upright posture', () => {
    const result = makeWalk(STYLES.ben, {
      from: -150, to: 150, speed: 120, startFrame: 0, frames: 90, fps: 30,
    });
    expect(result.arrivalFrame).toBeGreaterThan(0);
    expect(result.frames[result.arrivalFrame].pel[0]).toBeCloseTo(150, 1);
    expect(torsoLean(result.frames[20])).toBeLessThan(6);
    expect(torsoLean(result.frames[35])).toBeLessThan(6);
  });

  it('keeps a planted foot at a stable world position during the stance phase', () => {
    const result = makeWalk(STYLES.ben, {
      from: -150, to: 150, speed: 120, startFrame: 0, frames: 90, fps: 30,
    });
    const plantedXs = result.frames.slice(12, 17).map((frame) => frame.ftL[0]);
    expect(Math.max(...plantedXs) - Math.min(...plantedXs)).toBeLessThan(0.5);
  });

  it('includes alternating footfalls even for short movements', () => {
    const result = makeWalk(STYLES.ben, {
      from: 0, to: 45, speed: 120, startFrame: 0, frames: 30, fps: 30,
    });
    const leftLift = result.frames.some((frame) => frame.ftL[1] < -3);
    const rightLift = result.frames.some((frame) => frame.ftR[1] < -3);
    expect(leftLift || rightLift).toBe(true);
    expect(result.frames[result.arrivalFrame].pel[0]).toBeCloseTo(45, 1);
  });

  it('runs with visible foot lift and finishes at the requested destination', () => {
    const result = makeWalk(STYLES.ben, {
      from: 180, to: -180, speed: 260, startFrame: 0, frames: 60, fps: 30,
    });
    expect(result.frames.some((frame) => frame.ftL[1] < -8 || frame.ftR[1] < -8)).toBe(true);
    expect(result.frames[result.arrivalFrame].pel[0]).toBeCloseTo(-180, 1);
  });
});


describe('Nispa comic visual style', () => {
  it('keeps the original SBA styles intact and registers selectable comic variants', () => {
    expect(STYLES.ben.renderStyle ?? 'classic').toBe('classic');
    expect(STYLES.maya.renderStyle ?? 'classic').toBe('classic');
    expect(STYLES.prof.renderStyle ?? 'classic').toBe('classic');
    expect(STYLES.ben_comic.renderStyle).toBe('nispa_comic');
    expect(STYLES.maya_comic.renderStyle).toBe('nispa_comic');
    expect(STYLES.prof_comic.renderStyle).toBe('nispa_comic');
  });

  it('accepts comic variants in the same SceneScript validation and compiler path', () => {
    const script = structuredClone(baseScript);
    script.cast = { ben: { style: 'ben_comic' } };
    script.scenes[0].cast = { ben: { x: -100, facing: 1 } };
    expect(validateSceneScript(script)).toEqual([]);
    const timeline = compile(script as any, {});
    expect(timeline.characters).toHaveLength(1);
    expect(timeline.characters[0].style.renderStyle).toBe('nispa_comic');
  });
});
