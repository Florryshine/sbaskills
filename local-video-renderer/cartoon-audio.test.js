import test from "node:test";
import assert from "node:assert/strict";
import { buildMusicPlan } from "../lib/motion/direction-engine.js";
import { renderMusicBed } from "../lib/motion/audio/music.js";
import { buildSfxKit } from "../lib/motion/audio/sfx.js";

test("cartoon music plan aligns its cuts to the exact scene durations", () => {
  const scenes = [{ durationSeconds: 2.5 }, { durationSeconds: 3.25, isOutro: true }];
  const plan = buildMusicPlan({
    direction: { id: "cartoon-audio-test", musicKit: "bright" },
    scenes, seed: 42, totalDuration: 5.75, overrideStyle: "bright",
  });
  assert.deepEqual(plan.sceneBoundaries, [2.5, 5.75]);
  assert.ok(plan.beatSeconds > 0);
});

test("procedural music bed is a valid WAV and accepts narration ducking windows", () => {
  const scenes = [{ durationSeconds: 2.5 }, { durationSeconds: 3.25, isOutro: true }];
  const musicPlan = buildMusicPlan({
    direction: { id: "cartoon-audio-render-test", musicKit: "chill" },
    scenes, seed: 12, totalDuration: 5.75, overrideStyle: "chill",
  });
  const bed = renderMusicBed({
    musicPlan, totalDuration: 5.75,
    narrationWindows: [{ start: 0.35, end: 2.3 }, { start: 2.85, end: 5.4 }],
    seed: 12,
  });
  assert.equal(bed.wav.toString("ascii", 0, 4), "RIFF");
  assert.ok(bed.wav.length > 100_000);
  assert.ok(Math.abs(bed.durationSeconds - 7.35) < 0.02);
});

test("sound-effect kit synthesizes only requested supported effects", () => {
  const kit = buildSfxKit(["pop", "whoosh", "shimmer"], 19);
  assert.deepEqual(Object.keys(kit).sort(), ["pop", "shimmer", "whoosh"]);
  for (const sound of Object.values(kit)) {
    assert.equal(sound.buffer.toString("ascii", 0, 4), "RIFF");
    assert.ok(sound.durationSeconds > 0);
    assert.ok(sound.buffer.length > 1000);
  }
});
