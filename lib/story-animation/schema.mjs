export const STORY_ANIMATION_VERSION = 1;
export const DEFAULT_STORY_PROJECT = {
  version: STORY_ANIMATION_VERSION,
  title: "The Seed That Wouldn't Give Up",
  orientation: "9:16",
  fps: 30,
  theme: { background: "#101827", accent: "#f6c945", text: "#f8fafc", secondary: "#60a5fa" },
  characters: [{ id: "seed", name: "Seed", color: "#f6c945" }],
  scenes: [
    { id: "s1", duration: 4, location: "dark soil", narration: "Deep beneath the ground, a tiny seed waited.", caption: "EVERYTHING STARTS SOMEWHERE", action: "idle", mood: "wonder", visual: "soil" },
    { id: "s2", duration: 4, location: "underground", narration: "The world above looked impossibly far away.", caption: "THE DARK IS NOT THE END", action: "look", mood: "curious", visual: "roots" },
    { id: "s3", duration: 4, location: "rain", narration: "Then one day, rain found its way down.", caption: "A LITTLE WATER. A NEW CHANCE.", action: "bounce", mood: "hope", visual: "rain" },
    { id: "s4", duration: 4, location: "surface", narration: "The seed pushed through the soil and reached for the light.", caption: "KEEP GROWING", action: "grow", mood: "brave", visual: "sprout" },
    { id: "s5", duration: 4, location: "sunrise", narration: "It did not become a tree in one day. It simply refused to stop.", caption: "SMALL STEPS. BIG DESTINATIONS.", action: "wave", mood: "happy", visual: "sunrise" }
  ]
};

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const validHex = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value || "") ? value : fallback;

export function normalizeStoryProject(input = {}) {
  const source = input && typeof input === "object" ? input : {};
  const base = DEFAULT_STORY_PROJECT;
  const scenes = Array.isArray(source.scenes) && source.scenes.length ? source.scenes : base.scenes;
  return {
    version: STORY_ANIMATION_VERSION,
    title: String(source.title || base.title).slice(0, 120),
    orientation: ["9:16", "16:9", "1:1"].includes(source.orientation) ? source.orientation : "9:16",
    fps: 30,
    theme: {
      background: validHex(source.theme?.background, base.theme.background),
      accent: validHex(source.theme?.accent, base.theme.accent),
      text: validHex(source.theme?.text, base.theme.text),
      secondary: validHex(source.theme?.secondary, base.theme.secondary)
    },
    characters: (Array.isArray(source.characters) ? source.characters : base.characters).slice(0, 12).map((c, i) => ({
      id: String(c?.id || `character-${i+1}`), name: String(c?.name || `Character ${i+1}`).slice(0, 40),
      color: validHex(c?.color, base.theme.accent)
    })),
    scenes: scenes.slice(0, 40).map((scene, i) => ({
      ...(scene?.audio ? { audio: scene.audio } : {}),
      id: String(scene?.id || `scene-${i+1}`),
      duration: clamp(Number(scene?.duration) || 4, 1, 20),
      location: String(scene?.location || "studio").slice(0, 80),
      narration: String(scene?.narration || "").slice(0, 500),
      caption: String(scene?.caption || "").slice(0, 90),
      action: ["idle", "look", "bounce", "grow", "wave", "walk", "point"].includes(scene?.action) ? scene.action : "idle",
      mood: ["wonder", "curious", "hope", "brave", "happy", "serious"].includes(scene?.mood) ? scene.mood : "wonder",
      visual: ["soil", "roots", "rain", "sprout", "sunrise", "classroom", "city", "abstract"].includes(scene?.visual) ? scene.visual : "abstract"
    }))
  };
}

export function storyDurationInFrames(project) {
  const normalized = normalizeStoryProject(project);
  return Math.max(30, Math.ceil(normalized.scenes.reduce((sum, scene) => sum + scene.duration, 0) * 30));
}
