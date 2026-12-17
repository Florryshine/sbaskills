import { describe, expect, test } from 'bun:test';
import { parseScript } from './src/script/parser';
import { buildTimeline } from './src/timeline/builder';

const script = `
@title Nitrogen: From Air to Life
@subject biology
scene diagram
heading: Nitrogen: From Air to Life
sub: Why the atmosphere is not enough
narration: Why does nitrogen in the air not feed a plant directly? Follow the atom from the atmosphere into soil and living things.
draw: general.teacher scale:0.65 sync:Why does nitrogen
draw: chemistry.bohr-nitrogen scale:0.65 sync:not feed a plant
draw: biology.plant scale:0.65 sync:Follow the atom
draw: biology.roots scale:0.55 sync:atmosphere into soil
text: Nitrogen enters usable forms sync:living things
`.trim();

function build(layout = 'diagram') {
  const spec = parseScript(script.replace('scene diagram', 'scene ' + layout));
  const scene = spec.scenes[0];
  const words = scene.narration.split(/\s+/).map((word, index) => ({
    word,
    start: index * 0.55,
    end: (index + 1) * 0.55,
  }));
  return buildTimeline(spec, [{
    audioFile: 'nitrogen.wav',
    duration: words.length * 0.55,
    words,
  }]).timeline.scenes[0];
}

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

describe('Whiteboard visual layout protection', () => {
  test('does not begin body writing or drawings before the heading and subtitle finish', () => {
    const scene = build();
    const headerEnd = Math.max(
      ...[scene.heading, scene.sub].filter(Boolean).map((text) =>
        text!.wordRects.reduce((end, word) => Math.max(end, word.writeStart + word.writeDuration), 0),
      ),
    );
    for (const element of scene.elements) {
      expect(element.start).toBeGreaterThanOrEqual(headerEnd + 0.11);
    }
  });


  test('keeps pen activity continuous between visual beats and through the narration ending', () => {
    const scene = build();
    const ordered = [...scene.elements].sort((a, b) => a.start - b.start);
    const activityEnd = (element: typeof ordered[number]) => Math.max(
      element.start + element.drawDuration,
      ...(element.text?.wordRects.map((word) => word.writeStart + word.writeDuration) ?? []),
      ...(element.caption?.wordRects.map((word) => word.writeStart + word.writeDuration) ?? []),
    );
    const headerEnd = Math.max(
      ...[scene.heading, scene.sub].filter(Boolean).map((text) =>
        text!.wordRects.reduce((end, word) => Math.max(end, word.writeStart + word.writeDuration), 0),
      ),
    );
    expect(ordered[0].start - headerEnd).toBeLessThanOrEqual(0.15);
    for (let index = 0; index < ordered.length - 1; index++) {
      expect(activityEnd(ordered[index])).toBeGreaterThanOrEqual(ordered[index + 1].start - 0.12);
    }
    expect(activityEnd(ordered[ordered.length - 1])).toBeGreaterThanOrEqual(scene.duration - 0.82);
  });

  test('separates multiple diagrams in summary, list and equation layouts too', () => {
    for (const layout of ['summary', 'list', 'equation']) {
      const scene = build(layout);
      const drawings = scene.elements.filter((element) => element.spec.type === 'illustration');
      for (let left = 0; left < drawings.length; left++) {
        for (let right = left + 1; right < drawings.length; right++) {
          expect(overlaps(drawings[left].bbox!, drawings[right].bbox!)).toBe(false);
        }
      }
    }
  });

  test('keeps multiple diagrams out of the left teaching-text column', () => {
    const scene = build();
    const bodyText = scene.elements.find((element) => element.spec.type === 'text');
    expect(bodyText?.bbox).toBeDefined();
    const drawings = scene.elements.filter((element) => element.spec.type === 'illustration');
    expect(drawings.length).toBe(4);
    for (const drawing of drawings) {
      expect(drawing.bbox).toBeDefined();
      expect(overlaps(bodyText!.bbox!, drawing.bbox!)).toBe(false);
    }
  });
});
