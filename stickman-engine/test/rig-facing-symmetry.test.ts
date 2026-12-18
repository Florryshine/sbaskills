import { describe, expect, it } from 'bun:test';
import { buildFrame, idlePose } from '../src/motion/poses';
import { STYLES } from '../src/rig/character';
import { makeWalk } from '../src/motion/walk';
import { makeIdle } from '../src/motion/idle';

function makeWalkForTest(direction: 1 | -1) {
  return makeWalk(STYLES.ben, {
    from: -150 * direction,
    to: 150 * direction,
    speed: 120,
    startFrame: 0,
    frames: 90,
    fps: 30,
  }).frames;
}

describe('Stickman leg rig facing symmetry', () => {
  const makePose = (facing: 1 | -1) => buildFrame(STYLES.ben, {
    x: 0,
    y: -100,
    lean: 0,
    headTilt: 0,
    facing,
    armL: { mode: 'fk', sh: 0, el: 0 },
    armR: { mode: 'fk', sh: 0, el: 0 },
    // Mirror the world-space foot targets when the character turns.
    legL: { mode: 'ik', foot: [facing === 1 ? -11 : 11, 0] },
    legR: { mode: 'ik', foot: [facing === 1 ? 11 : -11, 0] },
  });

  it('mirrors anatomical hip anchors when facing left', () => {
    const right = makePose(1);
    const left = makePose(-1);
    expect(left.hipL[0]).toBeCloseTo(-right.hipL[0], 6);
    expect(left.hipR[0]).toBeCloseTo(-right.hipR[0], 6);
  });

  it('mirrors idle foot targets when facing left', () => {
    const right = idlePose(STYLES.ben, 0, 1);
    const left = idlePose(STYLES.ben, 0, -1);
    expect(left.legL).toEqual({ mode: 'ik', foot: [11, 0] });
    expect(left.legR).toEqual({ mode: 'ik', foot: [-11, 0] });
    expect(right.legL).toEqual({ mode: 'ik', foot: [-11, 0] });
    expect(right.legR).toEqual({ mode: 'ik', foot: [11, 0] });
  });

  it('mirrors each knee and ankle instead of crossing the legs on a turn', () => {
    const right = makePose(1);
    const left = makePose(-1);
    for (const joint of ['knL', 'knR', 'ftL', 'ftR'] as const) {
      expect(left[joint][0]).toBeCloseTo(-right[joint][0], 5);
      expect(left[joint][1]).toBeCloseTo(right[joint][1], 5);
    }
  });

  it('preserves thigh and shin lengths for both facing directions', () => {
    for (const frame of [makePose(1), makePose(-1)]) {
      const distance = (a: [number, number], b: [number, number]) =>
        Math.hypot(b[0] - a[0], b[1] - a[1]);
      expect(distance(frame.hipL, frame.knL)).toBeCloseTo(STYLES.ben.thigh, 4);
      expect(distance(frame.knL, frame.ftL)).toBeCloseTo(STYLES.ben.shin, 4);
      expect(distance(frame.hipR, frame.knR)).toBeCloseTo(STYLES.ben.thigh, 4);
      expect(distance(frame.knR, frame.ftR)).toBeCloseTo(STYLES.ben.shin, 4);
    }
  });
});

describe('Stickman idle symmetry', () => {
  it('mirrors the complete idle stream when facing left', () => {
    const right = makeIdle(STYLES.ben, { x: 0, facing: 1, startFrame: 0, frames: 24, fps: 30 });
    const left = makeIdle(STYLES.ben, { x: 0, facing: -1, startFrame: 0, frames: 24, fps: 30 });
    for (let i = 0; i < right.length; i++) {
      for (const joint of ['pel', 'neck', 'head', 'hipL', 'hipR', 'knL', 'knR', 'ftL', 'ftR'] as const) {
        expect(Math.abs(left[i][joint][0] + right[i][joint][0])).toBeLessThan(0.001);
        expect(Math.abs(left[i][joint][1] - right[i][joint][1])).toBeLessThan(0.001);
      }
    }
  });
});

describe('Stickman walking symmetry', () => {
  it('produces mirrored leftward and rightward walks with the same anatomical legs', () => {
    const right = makeWalkForTest(1);
    const left = makeWalkForTest(-1);
    expect(left).toHaveLength(right.length);
    let worst: { frame: number; joint: string; dx: number; dy: number } | null = null;
    for (let i = 0; i < right.length; i++) {
      for (const joint of ['pel', 'hipL', 'hipR', 'knL', 'knR', 'ftL', 'ftR'] as const) {
        const dx = Math.abs(left[i][joint][0] + right[i][joint][0]);
        const dy = Math.abs(left[i][joint][1] - right[i][joint][1]);
        if (!worst || Math.max(dx, dy) > Math.max(worst.dx, worst.dy)) {
          worst = { frame: i, joint, dx, dy };
        }
      }
    }
    if (worst && Math.max(worst.dx, worst.dy) >= 0.25) {
      throw new Error(`Mirrored walk diverges: ${JSON.stringify(worst)}`);
    }
  });
});
