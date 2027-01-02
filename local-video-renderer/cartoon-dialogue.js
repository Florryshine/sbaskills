// Dependency-free dialogue normalization shared by the Cartoon worker and tests.
const MAX_DIALOGUE_TURNS = 16;
const LISTENER_REACTIONS = [
  'Hmm, okay. Please continue.',
  'I see. What happens next?',
  'Interesting. Can you give an example?',
];

function narrationDialogueTurns(scene, refs, fallbackRef) {
  const narration = String(scene?.narration || '').trim();
  const sentences = narration.match(/[^.!?]+[.!?]?/gu)?.map((part) => part.trim()).filter(Boolean) || [];
  const source = sentences.length ? sentences : [narration];
  const turns = [];
  let speakerIndex = 0;
  for (const sentence of source) {
    const words = sentence.split(/\s+/).filter(Boolean);
    const chunks = [];
    for (let offset = 0; offset < words.length; offset += 14) chunks.push(words.slice(offset, offset + 14).join(' '));
    for (let chunkIndex = 0; chunkIndex < chunks.length && turns.length < MAX_DIALOGUE_TURNS; chunkIndex++) {
      const speakerRef = refs.length > 1 ? refs[speakerIndex % 2] : fallbackRef;
      turns.push({ speakerRef, text: chunks[chunkIndex], emotion: 'neutral' });
      speakerIndex++;
      if (refs.length > 1 && chunks.length > 1 && chunkIndex < chunks.length - 1 && turns.length < MAX_DIALOGUE_TURNS) {
        turns.push({
          speakerRef: refs[speakerIndex % 2],
          text: LISTENER_REACTIONS[(turns.length - 1) % LISTENER_REACTIONS.length],
          emotion: 'curious',
        });
        speakerIndex++;
      }
    }
  }
  if (refs.length > 1 && turns.length === 1 && turns.length < MAX_DIALOGUE_TURNS) {
    turns.push({ speakerRef: refs[1], text: 'Hmm, I see. Can you show me an example?', emotion: 'curious' });
  }
  return turns.slice(0, MAX_DIALOGUE_TURNS);
}

export function createDialogueTurns(scene, characterRefs = []) {
  const refs = [...new Set((characterRefs || []).filter((value) => typeof value === 'string' && value))];
  const fallbackRef = refs[0] || scene?.cast?.[0]?.ref || 'a';
  const supplied = Array.isArray(scene?.dialogueTurns) ? scene.dialogueTurns : [];
  const clean = [];
  for (let index = 0; index < supplied.length && clean.length < MAX_DIALOGUE_TURNS; index++) {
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
    for (let chunkIndex = 0; chunkIndex < chunks.length && clean.length < MAX_DIALOGUE_TURNS; chunkIndex++) {
      clean.push({ speakerRef, text: chunks[chunkIndex], emotion: typeof turn?.emotion === 'string' ? turn.emotion : 'neutral' });
      if (refs.length > 1 && chunkIndex < chunks.length - 1 && clean.length < MAX_DIALOGUE_TURNS) {
        clean.push({
          speakerRef: refs.find((ref) => ref !== speakerRef) || speakerRef,
          text: LISTENER_REACTIONS[(clean.length - 1) % LISTENER_REACTIONS.length],
          emotion: 'curious',
        });
      }
    }
  }
  const narrationWords = String(scene?.narration || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const dialogueWords = clean.flatMap((turn) => String(turn.text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  let narrationCursor = 0;
  for (const word of dialogueWords) {
    if (word === narrationWords[narrationCursor]) narrationCursor++;
    if (narrationCursor >= narrationWords.length) break;
  }
  // The narration is the canonical complete lesson transcript. Require every
  // narration word to appear in order in the spoken dialogue; equal word counts
  // alone can still hide omitted facts.
  if (narrationWords.length && narrationCursor < narrationWords.length) {
    return narrationDialogueTurns(scene, refs, fallbackRef);
  }
  if (refs.length > 1 && clean.length === 1 && clean.length < MAX_DIALOGUE_TURNS) {
    clean.push({ speakerRef: refs.find((ref) => ref !== clean[0].speakerRef) || refs[1], text: 'Hmm, I see. Can you show me an example?', emotion: 'curious' });
  }
  if (clean.length) return clean;
  return narrationDialogueTurns(scene, refs, fallbackRef);
}

export function separateCastMembers(cast = [], beats = []) {
  const nextCast = (Array.isArray(cast) ? cast : []).map((member) => ({ ...member }));
  const nextBeats = (Array.isArray(beats) ? beats : []).map((beat) => ({ ...beat }));
  const candidates = [760, 240, 500, 860, 140];
  for (let index = 1; index < nextCast.length; index++) {
    const member = nextCast[index];
    const x = Number(member.x ?? 500);
    const y = Number(member.y ?? 810);
    const overlaps = nextCast.slice(0, index).some((previous) =>
      Math.abs(x - Number(previous.x ?? 500)) < 180 &&
      Math.abs(y - Number(previous.y ?? 810)) < 120
    );
    if (!overlaps) continue;
    const targetX = candidates.find((candidate) => nextCast.slice(0, index).every((previous) =>
      Math.abs(candidate - Number(previous.x ?? 500)) >= 180 ||
      Math.abs(y - Number(previous.y ?? 810)) >= 120
    )) ?? (x < 500 ? 760 : 240);
    const deltaX = targetX - x;
    nextCast[index] = { ...member, x: targetX };
    for (const beat of nextBeats) {
      if (beat.ref !== member.ref || !Number.isFinite(Number(beat.x))) continue;
      beat.x = Math.max(100, Math.min(900, Number(beat.x) + deltaX));
    }
  }
  return { cast: nextCast, beats: nextBeats };
}

const FEMALE_PRESETS = new Set(['ada', 'zainab', 'ngozi', 'kemi']);
const MALE_PRESETS = new Set(['tobi', 'chidi', 'emeka', 'musa']);

// Character voice follows the character identity, never their array position.
// Explicit host_a/host_b overrides win; legacy preset metadata is normalized.
export function voiceForCharacter(character = {}, fallbackIndex = 0) {
  const explicit = String(character.voice || character.dna?.voice || '').toLowerCase();
  if (explicit === 'host_a' || explicit === 'host_b') return explicit;
  const preset = String(character.presetKey || '').toLowerCase();
  if (FEMALE_PRESETS.has(preset)) return 'host_a';
  if (MALE_PRESETS.has(preset)) return 'host_b';
  const name = String(character.name || '').trim().toLowerCase();
  if (name === 'ada' || name === 'zainab' || name === 'ngozi' || name === 'kemi') return 'host_a';
  if (name === 'tobi' || name === 'chidi' || name === 'emeka' || name === 'musa') return 'host_b';
  return fallbackIndex % 2 === 0 ? 'host_a' : 'host_b';
}
