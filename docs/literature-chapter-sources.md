# Prescribed Literature Chapter Sources

## Add a chapter

1. Apply the migration `supabase/migrations/20261207100000_knowledge_asset_chapter_sources.sql`.
2. Open **Admin → Knowledge Assets**.
3. Choose **Add Literature Chapter**.
4. Enter the novel title, chapter reference and the original chapter wording.
5. Save. The chapter becomes a Knowledge Asset with a dedicated `chapter_text` field.

Use one Knowledge Asset per chapter. Keep the original text; do not paste only an AI summary. The video engines pass up to 24,000 characters of source text into their planners.

## Use the chapter

Select the chapter Knowledge Asset in the relevant studio:

- Past Question Loops
- Video Studio
- Cartoon Studio
- Visual Learning
- Whiteboard Studio
- Motion Graphics Studio

The selected asset ID is passed through the existing job/project pipeline. The renderers, workers and output formats remain the same.

## Source-grounding behaviour

- The dedicated `chapter_text` field takes priority over generated summaries and scripts.
- Literature MCQs must include an exact excerpt that is checked against the source before saving.
- Video Studio scenes must include a source excerpt that is checked against the chapter.
- Cartoon, Visual Learning, Whiteboard and Motion Graphics receive the original source with instructions to preserve names, relationships, chronology and details.
- If no original chapter text is attached, the existing non-literature generation path remains available.

The adapter can also read structured chapter text embedded in older Knowledge Asset raw-content payloads. It does not treat ordinary generated narration as chapter source.
