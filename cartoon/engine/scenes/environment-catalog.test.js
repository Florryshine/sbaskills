const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../../..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const types = read("cartoon/engine/types.ts");
const concepts = read("cartoon/engine/scenes/concepts.tsx");
const props = read("cartoon/engine/scenes/props.tsx");
const storyboard = read("cartoon/server/storyboard.ts");
const environments = ["bedroom", "office", "hospital", "living-room", "restaurant"];
const sceneProps = ["table", "bed", "sofa", "computer", "monitor", "vehicle", "door", "window", "cabinet", "plate"];
test("new environments are present in type catalog, AI prompt and renderer registry", () => {
  for (const name of environments) {
    assert.ok(types.includes('"'+name+'"'), name+" missing from types");
    assert.ok(concepts.includes(name === "living-room" ? '"living-room": LivingRoom' : name+": "+name[0].toUpperCase()+name.slice(1)), name+" missing renderer");
    assert.ok(storyboard.includes(name+': "') || storyboard.includes('"'+name+'": "'), name+" missing prompt hint");
  }
});
test("new scene props have a typed catalog entry, SVG renderer and size", () => {
  for (const name of sceneProps) {
    assert.ok(types.includes('"'+name+'"'), name+" missing type");
    assert.ok(props.includes('case "'+name+'"'), name+" missing SVG renderer");
    assert.ok(props.includes(name+":"), name+" missing size entry");
  }
});
