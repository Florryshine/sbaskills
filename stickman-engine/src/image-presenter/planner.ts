import type { ImagePresenterAspectRatio, ImagePresenterMode, PresenterGesture, PresenterPosition } from './types';

export interface ImagePresenterVisualBeat {
  title: string;
  narration: string;
  visualSubject: string;
  visualRole?: 'comparison' | 'supporting' | 'diagram' | 'example' | 'summary';
}
export interface ImagePresenterPlannerInput {
  topic: string;
  script?: string;
  visualBeats?: ImagePresenterVisualBeat[];
  mode?: ImagePresenterMode | 'auto';
  aspectRatio?: ImagePresenterAspectRatio;
  presenterId?: string;
  maxScenes?: number;
}
export interface PlannedImageNeed {
  id: string; subject: string; searchQuery: string;
  role: 'main' | 'left' | 'right' | 'step' | 'diagram';
  narration?: string;
  distinctFrom?: string;
}
export interface PlannedPresenterCue {
  gesture: PresenterGesture; position: PresenterPosition;
  target?: { x: number; y: number };
}
export interface PlannedImagePresenterScene {
  id: string; type: ImagePresenterMode; title: string; narration: string; caption: string;
  imageNeeds: PlannedImageNeed[]; presenter: PlannedPresenterCue;
  layout: 'hero' | 'split' | 'sequence' | 'annotated'; rationale: string[];
}
export interface ImagePresenterScenePlan {
  version: 1; title: string; subject: string; mode: ImagePresenterMode;
  aspectRatio: ImagePresenterAspectRatio; presenterId: string;
  scenes: PlannedImagePresenterScene[]; warnings: string[];
}
const MODES: ImagePresenterMode[] = ['single-image', 'two-image-comparison', 'multi-image-sequence', 'diagram-explanation'];
function clean(value: string): string {
  return value.replace(/^\\s*(?:[-*•]|\\d+[.)])\\s*/, '').replace(/\\s+/g, ' ').trim();
}
function splitBeats(script: string): string[] {
  const lines = script.replace(/\\r/g, '').split(/\\n+/).map(clean).filter(Boolean);
  if (lines.length > 1) return lines;
  return (lines[0] ?? '').match(/[^.!?]+[.!?]?/g)?.map(s => s.trim()).filter(Boolean) ?? [];
}
function inferMode(input: ImagePresenterPlannerInput, text: string): ImagePresenterMode {
  if (input.mode && input.mode !== 'auto') return input.mode;
  const lower = text.toLowerCase();
  if (/\\b(vs\\.?|versus|compare|comparison|difference between|distinguish)\\b/.test(lower)) return 'two-image-comparison';
  if (/\\b(diagram|labelled|labeled|anatomy|parts of|structure of|cross[- ]section)\\b/.test(lower)) return 'diagram-explanation';
  if (/\\b(step[- ]by[- ]step|process|stages|sequence|how to|life cycle|water cycle)\\b/.test(lower)) return 'multi-image-sequence';
  return 'single-image';
}
function titleCase(value: string): string { return value.replace(/\\b\\w/g, c => c.toUpperCase()); }
function comparisonSubjects(text: string, topic: string): [string, string] {
  const source = topic + ' ' + text;
  const match = source.match(/(.+?)\\s+(?:vs\\.?|versus|compared with|compared to)\\s+(.+?)(?:[.!?:,]|$)/i);
  if (match) return [clean(match[1]), clean(match[2])];
  const between = source.match(/difference between\\s+(.+?)\\s+and\\s+(.+?)(?:[.!?:,]|$)/i);
  if (between) return [clean(between[1]), clean(between[2])];
  return [topic + ' first example', topic + ' contrasting example'];
}
function sceneBase(index: number, type: ImagePresenterMode, title: string, narration: string, imageNeeds: PlannedImageNeed[], layout: PlannedImagePresenterScene['layout'], gesture: PresenterGesture, rationale: string[]): PlannedImagePresenterScene {
  return { id: 'image-scene-' + String(index + 1).padStart(3, '0'), type, title, narration, caption: narration, imageNeeds, layout, presenter: { gesture, position: 'bottom-right' }, rationale };
}
function comparisonPlan(topic: string, beats: ImagePresenterVisualBeat[], aspectRatio: ImagePresenterAspectRatio, presenterId: string): ImagePresenterScenePlan {
  const [left, right] = comparisonSubjects('', topic);
  const opening = beats[0]?.narration || 'Let us compare ' + left + ' and ' + right + '.';
  const scenes: PlannedImagePresenterScene[] = [
    sceneBase(0, 'two-image-comparison', 'Meet both subjects', opening, [
      { id: 'image-scene-001-left', subject: left, searchQuery: left + ' educational image', role: 'left', distinctFrom: 'image-scene-001-right' },
      { id: 'image-scene-001-right', subject: right, searchQuery: right + ' educational image', role: 'right', distinctFrom: 'image-scene-001-left' },
    ], 'split', 'point-left', ['Start with both subjects visible together so learners understand what is being compared.']),
  ];
  const supporting = beats.slice(1).filter(beat => beat.visualSubject && beat.narration).slice(0, 8);
  if (supporting.length) {
    scenes.push(sceneBase(1, 'multi-image-sequence', 'The details that explain the difference',
      'Now let us examine the important features one by one. Each visual highlights a feature that helps explain the comparison.',
      supporting.map((beat, index) => ({
        id: 'image-scene-002-step-' + (index + 1),
        subject: beat.visualSubject.slice(0, 100),
        searchQuery: beat.visualSubject.slice(0, 120),
        narration: beat.narration,
        role: 'step',
      })), 'sequence', 'point-right',
      ['Follow the side-by-side overview with multiple supporting visuals, not just the original two images.', 'Each step has its own spoken explanation and image search.']));
  }
  return { version: 1, title: topic, subject: topic, mode: 'two-image-comparison', aspectRatio, presenterId, scenes, warnings: supporting.length < 2 ? ['The comparison has fewer than two supporting visual beats. Generate a fuller script or add more feature explanations before acquiring images.'] : [] };
}
function makeScene(mode: ImagePresenterMode, index: number, narration: string, topic: string, sequenceParts: string[] = []): PlannedImagePresenterScene {
  const id = 'image-scene-' + String(index + 1).padStart(3, '0');
  const title = titleCase((narration.split(/[.!?:]/)[0] || topic).slice(0, 64));
  let imageNeeds: PlannedImageNeed[] = [];
  let layout: PlannedImagePresenterScene['layout'] = 'hero';
  let gesture: PresenterGesture = 'explain';
  const rationale: string[] = [];
  if (mode === 'two-image-comparison') {
    const [left, right] = comparisonSubjects(narration, topic);
    imageNeeds = [
      { id: id + '-left', subject: left, searchQuery: left, role: 'left', distinctFrom: id + '-right' },
      { id: id + '-right', subject: right, searchQuery: right, role: 'right', distinctFrom: id + '-left' },
    ];
    layout = 'split'; gesture = 'point-left';
    rationale.push('Comparison intent detected; retrieve left and right assets independently.');
  } else if (mode === 'multi-image-sequence') {
    const parts = sequenceParts.length ? sequenceParts : splitBeats(narration);
    imageNeeds = (parts.length > 1 ? parts : [narration]).slice(0, 8).map((part, step) => ({
      id: id + '-step-' + (step + 1), subject: part.slice(0, 100), searchQuery: part.slice(0, 100), role: 'step',
    }));
    layout = 'sequence'; gesture = 'point-right';
    rationale.push('Ordered process/sequence intent detected; preserve supplied beat order.');
  } else if (mode === 'diagram-explanation') {
    imageNeeds = [{ id: id + '-diagram', subject: topic, searchQuery: topic + ' labelled educational diagram', role: 'diagram' }];
    layout = 'annotated'; gesture = 'point-up';
    rationale.push('Diagram intent detected; acquire one clear diagram and add editable annotations later.');
  } else {
    imageNeeds = [{ id: id + '-main', subject: topic, searchQuery: topic, role: 'main' }];
    rationale.push('Single visual focus selected; keep image dominant and presenter secondary.');
  }
  if (/\\b(why|cause|because|reason)\\b/i.test(narration)) gesture = 'think';
  if (/\\b(important|remember|warning|danger)\\b/i.test(narration)) gesture = 'point-up';
  return { id, type: mode, title, narration, caption: narration, imageNeeds, presenter: { gesture, position: 'bottom-right' }, layout, rationale };
}
/** Pure deterministic planner: no model calls, provider calls, or fabricated media URLs. */
export function planImagePresenter(input: ImagePresenterPlannerInput): ImagePresenterScenePlan {
  const topic = clean(input.topic || '');
  if (!topic) throw new Error('A topic is required to plan an Image Presenter video.');
  const script = (input.script ?? '').trim();
  const mode = inferMode(input, topic + '\\n' + script);
  const rawBeats = splitBeats(script);
  const maxScenes = Math.max(1, Math.min(12, Math.floor(input.maxScenes ?? 6)));
  if (mode === 'two-image-comparison') {
    const visualBeats = input.visualBeats?.length ? input.visualBeats.slice(0, 9) : rawBeats.slice(0, 9).map((narration, index) => ({
      title: titleCase(narration.split(/[.!?:]/)[0].slice(0, 60) || 'Supporting detail ' + (index + 1)),
      narration,
      visualSubject: narration.split(/[.!?]/)[0].slice(0, 90),
      visualRole: index === 0 ? 'comparison' as const : 'supporting' as const,
    }));
    return comparisonPlan(topic, visualBeats, input.aspectRatio ?? '9:16', input.presenterId ?? 'prof');
  }
  if (mode === 'single-image' && input.visualBeats?.length) {
    const scenes = input.visualBeats.slice(0, maxScenes).map((beat, index) => {
      const scene = makeScene('single-image', index, beat.narration, topic);
      scene.title = beat.title || scene.title;
      scene.imageNeeds[0].subject = beat.visualSubject || topic;
      scene.imageNeeds[0].searchQuery = beat.visualSubject || topic;
      return scene;
    });
    return { version: 1, title: topic, subject: topic, mode, aspectRatio: input.aspectRatio ?? '9:16', presenterId: input.presenterId ?? 'prof', scenes, warnings: [] };
  }
  const beats = mode === 'multi-image-sequence'
    ? [rawBeats.length ? rawBeats.join(' ') : topic]
    : (rawBeats.length ? rawBeats : [topic]).slice(0, maxScenes);
  const warnings: string[] = [];
  if (mode === 'two-image-comparison' && !/\\b(vs\\.?|versus|compared with|compared to|difference between)\\b/i.test(topic + ' ' + script))
    warnings.push('Comparison mode selected, but two explicit subjects were not found. Review both image subjects before retrieval.');
  if (mode === 'multi-image-sequence' && rawBeats.length <= 1)
    warnings.push('Only one script beat was supplied. Add numbered steps or separate lines for a meaningful sequence.');
  if (mode === 'diagram-explanation' && !/\\b(diagram|labelled|labeled|anatomy|parts of|structure of|cross[- ]section)\\b/i.test(topic + ' ' + script))
    warnings.push('Diagram mode selected without a clear diagram keyword. Confirm the intended source diagram.');
  if (mode === 'multi-image-sequence' && rawBeats.length > 8) warnings.push('Sequence was capped at eight image steps; split longer processes into separate videos.');
  else if (mode !== 'multi-image-sequence' && rawBeats.length > maxScenes) warnings.push('Script was capped at ' + maxScenes + ' scenes; remaining beats were omitted.');
  return { version: 1, title: topic, subject: topic, mode, aspectRatio: input.aspectRatio ?? '9:16', presenterId: input.presenterId ?? 'prof',
    scenes: beats.map((beat, index) => makeScene(mode, index, beat, topic, mode === 'multi-image-sequence' ? rawBeats.slice(0, 8) : [])), warnings };
}
export function isImagePresenterMode(value: unknown): value is ImagePresenterMode {
  return typeof value === 'string' && MODES.includes(value as ImagePresenterMode);
}
