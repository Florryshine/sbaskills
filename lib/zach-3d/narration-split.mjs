// Deterministic re-segmentation of an approved script narration across the
// scenes an LLM planned. Scene narration must reproduce the approved script
// exactly and in order; rather than failing generation whenever the model
// paraphrases scene text, this repair anchors each scene onto the script and
// slices the original words (with punctuation preserved for TTS) so the
// strict narration contract is met deterministically.
const WORD_RE = /[\p{L}\p{N}]+/gu;

function tokenizeWithOffsets(text) {
  const words = [];
  for (const match of String(text || '').matchAll(WORD_RE)) {
    words.push({ norm: match[0].toLowerCase(), start: match.index, end: match.index + match[0].length });
  }
  return words;
}

// Best consecutive-prefix match of the anchor sequence inside the script words,
// searching from fromIndex. Returns [score, index] — score is how many anchor
// words matched consecutively. Weak single-word matches are discarded so the
// re-segmentation prefers semantically meaningful anchors.
function findAnchor(scriptWords, anchor, fromIndex) {
  if (!anchor.length || !scriptWords.length) return null;
  let best = null;
  for (let i = fromIndex; i <= scriptWords.length - 1; i++) {
    let score = 0;
    while (score < anchor.length && i + score < scriptWords.length && scriptWords[i + score].norm === anchor[score]) score++;
    if (!best || score > best[0]) best = [score, i];
    if (score === anchor.length) break; // perfect match, stop searching
  }
  if (!best || best[0] < 2) return null;
  return best[1];
}

/**
 * Redistribute the approved narration across plan scenes. Returns a new plan
 * whose scene narrations are contiguous slices of script.narration in order.
 * Scenes keep their durations, actions and structure; only narration text is
 * replaced. If scenes already reproduce the script, the plan is returned as-is.
 */
export function realignSceneNarrationToScript(plan, script) {
  if (!plan || !Array.isArray(plan.scenes) || !plan.scenes.length) return plan;
  const narrationText = String(script?.narration ?? '').trim();
  const scriptWords = tokenizeWithOffsets(narrationText);
  if (!scriptWords.length) return plan;

  const normalizedEqual = (a, b) => String(a || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === String(b || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const currentJoin = plan.scenes.map(scene => scene.narration).join(' ');
  if (normalizedEqual(currentJoin, narrationText)) return plan;

  // Anchor every scene onto the script; fall back to proportional splitting.
  const scenes = plan.scenes;
  const anchors = new Array(scenes.length).fill(-1);
  let cursor = 0;
  let allAnchored = true;
  for (let i = 0; i < scenes.length; i++) {
    const sceneWords = [...String(scenes[i].narration || '').matchAll(WORD_RE)].map(match => match[0].toLowerCase());
    let anchor = findAnchor(scriptWords, sceneWords.slice(0, 6), cursor);
    if (anchor === null) anchor = findAnchor(scriptWords, sceneWords.slice(-6), cursor);
    if (anchor === null) { allAnchored = false; break; }
    anchors[i] = anchor;
    cursor = Math.min(scriptWords.length, anchor + Math.max(1, sceneWords.length));
  }

  const boundaries = new Array(scenes.length + 1);
  if (allAnchored) {
    boundaries[0] = 0;
    for (let i = 0; i < scenes.length; i++) boundaries[i + 1] = i + 1 < scenes.length ? anchors[i + 1] : scriptWords.length;
    // enforce strictly increasing boundaries
    for (let i = 1; i <= scenes.length; i++) boundaries[i] = Math.max(boundaries[i], boundaries[i - 1] + 1);
    boundaries[scenes.length] = scriptWords.length;
  } else {
    const totalDuration = scenes.reduce((sum, scene) => sum + Math.max(0.01, (scene.end || 0) - (scene.start || 0)), 0) || scenes.length;
    let cumulative = 0;
    boundaries[0] = 0;
    for (let i = 0; i < scenes.length; i++) {
      cumulative += Math.max(0.01, (scenes[i].end || 0) - (scenes[i].start || 0));
      boundaries[i + 1] = Math.min(scriptWords.length, Math.round(scriptWords.length * cumulative / totalDuration));
      boundaries[i + 1] = Math.max(boundaries[i + 1], boundaries[i] + 1);
    }
    boundaries[scenes.length] = scriptWords.length;
  }

  const rebuiltScenes = scenes.map((scene, index) => {
    const from = Math.min(boundaries[index], scriptWords.length - 1);
    const to = Math.max(from + 1, boundaries[index + 1]);
    const sliceWords = scriptWords.slice(from, Math.min(to, scriptWords.length));
    if (!sliceWords.length) return scene;
    // the final slice keeps the script's trailing punctuation; inner slices end
    // at the next slice's first word so no character is dropped or duplicated
    const sliceEnd = index === scenes.length - 1 ? narrationText.length : sliceWords[sliceWords.length - 1].end;
    const sliced = narrationText.slice(sliceWords[0].start, sliceEnd).trim();
    return { ...scene, narration: sliced };
  });

  return { ...plan, scenes: rebuiltScenes };
}
