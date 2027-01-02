// Dependency-free dialogue normalization shared by the Cartoon worker and tests.
export function createDialogueTurns(scene, characterRefs = []) {
  const refs = [...new Set((characterRefs || []).filter((value) => typeof value === 'string' && value))];
  const fallbackRef = refs[0] || scene?.cast?.[0]?.ref || 'a';
  const supplied = Array.isArray(scene?.dialogueTurns) ? scene.dialogueTurns : [];
  const clean = supplied.map((turn, index) => ({
    speakerRef: refs.includes(turn?.speakerRef) ? turn.speakerRef : refs[index % Math.max(1, refs.length)] || fallbackRef,
    text: String(turn?.text || '').replace(/\s+/g, ' ').trim().slice(0, 360),
    emotion: typeof turn?.emotion === 'string' ? turn.emotion : 'neutral',
  })).filter((turn) => turn.text).slice(0, 8);
  if (clean.length) {
    if (refs.length > 1) {
      for (let i = 1; i < clean.length; i++) {
        if (clean[i].speakerRef === clean[i - 1].speakerRef) {
          clean[i].speakerRef = refs.find((ref) => ref !== clean[i - 1].speakerRef) || clean[i].speakerRef;
        }
      }
    }
    return clean;
  }
  // Older saved projects have one narration paragraph. Convert it to short,
  // alternating turns so both on-screen characters can participate.
  const words = String(scene?.narration || '').trim().split(/\s+/).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < words.length; i += 14) chunks.push(words.slice(i, i + 14).join(' '));
  return (chunks.length ? chunks : [String(scene?.narration || '').trim()]).filter(Boolean).slice(0, 8).map((text, index) => ({
    speakerRef: refs.length > 1 ? refs[index % 2] : fallbackRef,
    text, emotion: index % 2 ? 'curious' : 'neutral',
  }));
}
