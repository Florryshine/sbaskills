// Dependency-free dialogue normalization shared by the Cartoon worker and tests.
export function createDialogueTurns(scene, characterRefs = []) {
  const refs = [...new Set((characterRefs || []).filter((value) => typeof value === 'string' && value))];
  const fallbackRef = refs[0] || scene?.cast?.[0]?.ref || 'a';
  const supplied = Array.isArray(scene?.dialogueTurns) ? scene.dialogueTurns : [];
  const clean = [];
  for (let index = 0; index < supplied.length && clean.length < 8; index++) {
    const turn = supplied[index];
    const text = String(turn?.text || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const words = text.split(' ');
    let speakerRef = refs.includes(turn?.speakerRef) ? turn.speakerRef : refs[index % Math.max(1, refs.length)] || fallbackRef;
    if (refs.length > 1 && clean.length && clean[clean.length - 1].speakerRef === speakerRef) {
      speakerRef = refs.find((ref) => ref !== speakerRef) || speakerRef;
    }
    const chunks = [];
    for (let offset = 0; offset < words.length; offset += 14) chunks.push(words.slice(offset, offset + 14).join(' '));
    for (let chunkIndex = 0; chunkIndex < chunks.length && clean.length < 8; chunkIndex++) {
      clean.push({
        speakerRef, text: chunks[chunkIndex],
        emotion: typeof turn?.emotion === 'string' ? turn.emotion : 'neutral',
      });
      // When a single authored turn is long, let the listener react between
      // chunks instead of assigning the speaker's unfinished sentence to them.
      if (refs.length > 1 && chunkIndex < chunks.length - 1 && clean.length < 8) {
        clean.push({
          speakerRef: refs.find((ref) => ref !== speakerRef) || speakerRef,
          text: 'Hmm, okay. Please continue.',
          emotion: 'curious',
        });
      }
    }
  }
  if (clean.length) {
    if (refs.length > 1 && clean.length === 1) {
      clean.push({ speakerRef: refs.find((ref) => ref !== clean[0].speakerRef) || refs[1], text: 'Hmm, I see. Can you show me an example?', emotion: 'curious' });
    }
    return clean;
  }
  // Older saved projects have one narration paragraph. Convert it to short,
  // alternating turns so both on-screen characters can participate.
  const words = String(scene?.narration || '').trim().split(/\s+/).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < words.length; i += 14) chunks.push(words.slice(i, i + 14).join(' '));
  const turns = [];
  const mainSpeaker = refs[0] || fallbackRef;
  const listener = refs.find((ref) => ref !== mainSpeaker);
  const spokenChunks = chunks.length ? chunks : [String(scene?.narration || '').trim()];
  for (let index = 0; index < spokenChunks.length && turns.length < 8; index++) {
    if (spokenChunks[index]) turns.push({ speakerRef: mainSpeaker, text: spokenChunks[index], emotion: 'neutral' });
    if (listener && index < spokenChunks.length - 1 && turns.length < 8) {
      turns.push({ speakerRef: listener, text: 'Hmm, okay. Please continue.', emotion: 'curious' });
    }
  }
  if (listener && turns.length === 1) {
    turns.push({ speakerRef: listener, text: 'Hmm, I see. Can you show me an example?', emotion: 'curious' });
  }
  return turns.slice(0, 8);
}
