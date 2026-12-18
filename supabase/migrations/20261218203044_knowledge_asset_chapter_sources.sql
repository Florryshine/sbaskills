-- Store the original prescribed-literature chapter independently from
-- summaries and generated scripts. Existing Knowledge Asset fields remain intact.
alter table public.knowledge_assets
  add column if not exists chapter_text text,
  add column if not exists chapter_reference text;

comment on column public.knowledge_assets.chapter_text is
  'Original source text for a prescribed literature chapter. Video engines must ground chapter-specific facts in this text.';
comment on column public.knowledge_assets.chapter_reference is
  'Human-readable source reference, e.g. Chapter 4 or Part Two, Chapter 3.';
