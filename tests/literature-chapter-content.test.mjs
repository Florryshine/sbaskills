import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSourceText,
  extractChapterSource,
  buildChapterEvidenceInstructions,
  excerptExistsInSource,
} from '../lib/literature/chapter-content.js';

test('extracts chapter prose from serialized raw_content without replacing it with summary', () => {
  const chapter = 'In the morning, Ada entered the room and placed the blue envelope beside her father. '.repeat(3);
  const asset = {
    summary: 'A short summary of the chapter.',
    raw_content: JSON.stringify({ chapterText: chapter, sceneNotes: [{ narration: 'A scene narration that is longer than forty characters.' }] }),
  };
  assert.equal(extractChapterSource(asset), chapter.trim());
});

test('reads and prioritizes the dedicated Knowledge Asset chapter_text field', () => {
  const chapter = 'This is the original chapter wording, stored separately from the generated Knowledge Asset summary.';
  const longerGeneratedScript = 'Generated narration that must never replace the original chapter. '.repeat(5);
  assert.equal(extractChapterSource({ summary: 'A generated summary.', raw_content: longerGeneratedScript, chapter_text: chapter }), chapter);
});

test('accepts explicit chapter text and normalizes whitespace', () => {
  const source = 'Chapter 2\r\n\r\nAda   opened the letter and read it aloud to her brother.';
  assert.equal(extractChapterSource({}, source), 'Chapter 2\n\nAda opened the letter and read it aloud to her brother.');
});

test('does not mistake a generated Cartoon storyboard for original chapter text', () => {
  const asset = {
    raw_content: JSON.stringify({
      title: 'A Cartoon Lesson',
      description: 'A long description of an educational cartoon scene that is not a novel chapter.',
      scenes: [{ heading: 'Opening', narration: 'A narrator explains a general educational topic with a character in a classroom.' }],
    }),
  };
  assert.equal(extractChapterSource(asset), '');
});

test('does not treat an ordinary Knowledge Asset script as a literature chapter', () => {
  const generatedScript = 'A narrator explains a general classroom topic with examples and a motivational conclusion. '.repeat(3);
  assert.equal(extractChapterSource({ subject: 'Biology', topic_type: 'learning', raw_content: generatedScript }), '');
});

test('allows plain raw_content as a source for a Literature Knowledge Asset', () => {
  const chapter = 'A student entered the library and found the letter hidden beneath the old exercise book. '.repeat(2);
  assert.equal(extractChapterSource({ subject: 'Literature', raw_content: chapter }), chapter.trim());
});

test('returns no source when the asset contains only short metadata', () => {
  assert.equal(extractChapterSource({ summary: 'Brief summary', keyword: 'Novel' }), '');
});

test('builds explicit no-invention evidence instructions', () => {
  const prompt = buildChapterEvidenceInstructions('Ada opened the blue envelope beside her father.', 'Chapter 2');
  assert.match(prompt, /only authority for chapter-specific facts/);
  assert.match(prompt, /Never fabricate a[\s\S]+quotation/);
  assert.match(prompt, /Chapter 2/);
});

test('checks evidence excerpts against normalized source text', () => {
  const source = 'Ada opened the blue envelope beside her father.';
  assert.equal(excerptExistsInSource('Ada opened the blue envelope beside her father.', source), true);
  assert.equal(excerptExistsInSource('Ada opened a red envelope beside her mother.', source), false);
});
