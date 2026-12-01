import test from "node:test";
import assert from "node:assert/strict";
import { defaultCastPosition, defaultPropPosition, layoutGuidance } from "./scene-composition.js";

test("composition defaults provide distinct cast anchors for each layout", () => {
  assert.equal(defaultCastPosition("focus-left", 0).x, 360);
  assert.equal(defaultCastPosition("focus-right", 0).x, 640);
  assert.deepEqual([defaultCastPosition("split", 0).x, defaultCastPosition("split", 1).x], [300, 700]);
  assert.deepEqual([defaultCastPosition("journey", 0).x, defaultCastPosition("journey", 1).x], [180, 820]);
  assert.equal(defaultCastPosition("diagram", 0).x, 170);
});

test("prop defaults stay on the intended teaching side and inside the frame", () => {
  assert.ok(defaultPropPosition("focus-left", 0).x > 500);
  assert.ok(defaultPropPosition("focus-right", 0).x < 500);
  for (const layout of ["focus-left", "focus-right", "focus-center", "split", "journey", "diagram"]) {
    const position = defaultPropPosition(layout, 3, 4);
    assert.ok(position.x >= 80 && position.x <= 920);
    assert.ok(position.y >= 100 && position.y <= 900);
  }
});

test("every layout has useful storyboard guidance and unknown layouts fall back safely", () => {
  for (const layout of ["focus-left", "focus-right", "focus-center", "split", "journey", "diagram"]) {
    assert.ok(layoutGuidance(layout).length > 20);
  }
  assert.equal(defaultCastPosition("unknown", 0).x, 500);
  assert.match(layoutGuidance("unknown"), /centre/);
});


test("timed character beats switch actions and interpolate positions", async () => {
  const { characterStateAt } = await import("./scene-composition.js");
  const scene = {
    cast: [{ ref: "a", action: "talk", expression: "happy", x: 300, y: 810 }],
    beats: [
      { ref: "a", at: 2, action: "walk", expression: "curious", x: 500, y: 810 },
      { ref: "a", at: 4, action: "point", expression: "proud", x: 700, y: 810 },
    ],
  };
  assert.equal(characterStateAt(scene, "a", 1).action, "talk");
  assert.equal(characterStateAt(scene, "a", 2).action, "walk");
  assert.equal(characterStateAt(scene, "a", 3).x, 600);
  assert.equal(characterStateAt(scene, "a", 4).action, "point");
  assert.equal(characterStateAt(scene, "a", 4).expression, "proud");
  assert.equal(characterStateAt(scene, "missing", 3), null);
});
