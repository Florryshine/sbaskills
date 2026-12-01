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
