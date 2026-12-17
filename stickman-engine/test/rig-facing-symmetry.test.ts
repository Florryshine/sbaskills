import { describe, expect, it } from 'bun:test';
import { buildFrame } from '../src/motion/poses';
import { STYLES } from '../src/rig/character';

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
