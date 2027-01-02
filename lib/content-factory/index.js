// lib/content-factory/index.js
//
// PATCHED: generators can now attach a `_media` instruction to a row
// (stripped before the content_assets insert, used afterward to call the
// real carousel-engine / queue a real video_scripts row). Everything else
// about the orchestration (parallel generators, isolated failures,
// regenerateOne's version/archive behavior) is unchanged.

import { createAdminClient } from '@/lib/supabase-admin';
import { getOrGenerateComponentForAsset, getReadyComponentForAsset, recordComponentUse } from '@/lib/ka-package';
import { generateInstagram } from './generators/instagram';
import { generateFacebook } from './generators/facebook';
import { generateTelegram } from './generators/telegram';
import { generateLinkedIn } from './generators/linkedin';
import { generateX } from './generators/x';
import { generatePinterest } from './generators/pinterest';
import { generateYouTube } from './generators/youtube';
import { generateTikTok } from './generators/tiktok';
import { generateFounderPost } from './generators/founder';
import { attachCarouselMedia, queueVideoScript, attachHeroImage } from './media-attach';

// Registry — adding a new platform later means writing one generator file
// and adding one line here. Nothing else in the pipeline needs to change.
const GENERATORS = {
  instagram: generateInstagram,
  facebook: generateFacebook,
  telegram: generateTelegram,
  linkedin: generateLinkedIn,
  x: generateX,
  pinterest: generatePinterest,
  youtube: generateYouTube,
  tiktok: generateTikTok,
  founder: generateFounderPost,
};

// Default platform set when the caller doesn't specify one — deliberately
// excludes 'founder'. A founder-voice post isn't appropriate for every
// topic (see generators/founder.js's anti-manufactured-inspiration rule),
// so it stays opt-in only, never bundled into "generate everything".
const DEFAULT_PLATFORMS = Object.keys(GENERATORS).filter((p) => p !== 'founder');

/**
 * Strips the `_media` instruction off a generator row before insert (it's
 * not a content_assets column) and returns both pieces separately so the
 * caller can re-attach media after the row has a real id.
 */
function splitMedia(row) {
  const { _media, ...contentFields } = row;
  return { contentFields, media: _media || null };
}

/**
 * After a content_assets row is inserted, attach whatever real media it
 * needs (if any). Never throws past this point — a failed carousel render
 * or video queue shouldn't roll back the draft itself; it just means that
 * one row's media didn't attach and shows up empty in the review dashboard,
 * same as any other partial failure in this pipeline.
 */
async function attachMediaIfNeeded(insertedRow, media) {
  if (!media) return { ok: true };
  try {
    if (media.type === 'carousel') {
      await attachCarouselMedia(insertedRow.id, {
        title: insertedRow.title,
        summary: media.summary,
        slides: media.slides,
        platform: media.platform,
      });
    } else if (media.type === 'video_script') {
      await queueVideoScript(insertedRow.id, {
        title: insertedRow.title,
        format: media.format,
        segments: media.segments,
      });
    } else if (media.type === 'hero_image') {
      await attachHeroImage(insertedRow.id, {
        title: insertedRow.title,
        category: media.category,
        searchQuery: media.searchQuery,
        preset: media.preset,
      });
    }
    return { ok: true };
  } catch (err) {
    console.error(`Media attach failed for content_asset ${insertedRow.id}:`, err);
    return { ok: false, error: err.message };
  }
}

/**
 * Generate every platform's content for a knowledge asset and save as drafts.
 * Platforms that fail don't block the others — each is isolated and reported.
 *
 * @param {string} knowledgeAssetId
 * @param {string[]} [platforms] - subset of GENERATORS keys; defaults to all
 * @param {Object} [options] - per-platform extra args, keyed by platform.
 *   Only the founder generator currently reads anything here:
 *   { founder: { voiceMode: 'founder'|'mentor'|'funny'|'reflective', founderContext: string } }
 *   Every other generator ignores its second argument, so this is safe to
 *   pass unconditionally.
 */
export async function runContentFactory(knowledgeAssetId, platforms = DEFAULT_PLATFORMS, options = {}) {
  const supabase = createAdminClient();

  const { data: asset, error: assetError } = await supabase
    .from('knowledge_assets')
    .select('*')
    .eq('id', knowledgeAssetId)
    .single();

  if (assetError || !asset) {
    throw new Error(`Knowledge asset not found: ${knowledgeAssetId}`);
  }

  const shared = {};
  const sharedFailures = {};
  const selected = new Set(platforms || DEFAULT_PLATFORMS);
  const prepare = async (type, predicate) => {
    if (![...selected].some(predicate)) return;
    // A scheduled format hint asks each platform generator to create its own format-specific slides.
    if (type === 'carousel_slides' && [...selected].some((platform) => options[platform]?.formatHint)) return;
    try {
      const result = await getOrGenerateComponentForAsset(asset, type);
      shared[type] = result.component;
    } catch (error) {
      // A concurrent request already owns this component. Do not let each
      // platform independently regenerate the same shared material.
      if (String(error.message || '').startsWith('COMPONENT_GENERATION_IN_PROGRESS:')) {
        sharedFailures[type] = true;
      }
      console.warn(`Shared ${type} unavailable; platform fallback behavior applies:`, error.message);
    }
  };
  const loadOptional = async (type, predicate) => {
    if (![...selected].some(predicate)) return;
    try {
      const component = await getReadyComponentForAsset(asset, type);
      if (component) shared[type] = component;
    } catch (error) {
      console.warn(`Optional ${type} foundation could not be loaded:`, error.message);
    }
  };
  // Caption foundations are reused only when already generated in the
  // Content Package UI; generating one here would add an extra paid call.
  await loadOptional('caption_base', (p) => ['instagram','facebook','telegram','linkedin','x','tiktok'].includes(p));
  await prepare('carousel_slides', (p) => ['instagram','facebook','telegram','linkedin','x'].includes(p));
  await loadOptional('short_script', (p) => ['youtube','tiktok'].includes(p));
  await loadOptional('seo_meta', (p) => ['youtube','pinterest'].includes(p));

  const results = { succeeded: [], failed: [] };

  // Run generators in parallel — they're independent LLM calls, no reason
  // to serialize them and make the admin wait 8x as long.
  await Promise.all(
    platforms.map(async (platform) => {
      const generator = GENERATORS[platform];
      if (!generator) {
        results.failed.push({ platform, error: 'No generator registered' });
        return;
      }
      try {
        const requiredShared = {
          caption_base: ['instagram','facebook','telegram','linkedin','x','tiktok'],
          carousel_slides: ['instagram','facebook','telegram','linkedin','x'],
          short_script: ['youtube','tiktok'],
          seo_meta: ['youtube','pinterest'],
        };
        const blockedComponent = Object.entries(requiredShared).find(([type, consumers]) =>
          consumers.includes(platform) && sharedFailures[type]
        );
        if (blockedComponent) {
          throw new Error('Shared component is already being generated by another request; retry this platform shortly.');
        }
        const platformOptions = {
          ...(options[platform] || {}),
          ...(shared.caption_base ? { sharedCaptionBase: shared.caption_base.body } : {}),
          ...(shared.carousel_slides ? { sharedSlides: shared.carousel_slides.body.slides } : {}),
          ...(shared.short_script ? { sharedShortScript: shared.short_script.body } : {}),
          ...(shared.seo_meta ? { sharedSeoMeta: shared.seo_meta.body } : {}),
        };
        const rows = await generator(asset, platformOptions); // array of content_assets-shaped objects (+ optional _media)
        // Autopilot only needs one canonical creative per platform. Skip the extra stock-photo fallback
        // variant so a four-platform slot can render within the serverless cron budget.
        const selectedRows = platformOptions.singleVariant
          ? rows.filter((row) => row._media?.type !== 'hero_image')
          : rows;
        const split = selectedRows.map(splitMedia);
        const componentConsumers = {
          caption_base: ['instagram','facebook','telegram','linkedin','x','tiktok'],
          carousel_slides: ['instagram','facebook','telegram','linkedin','x'],
          short_script: ['youtube','tiktok'],
          seo_meta: ['youtube','pinterest'],
        };
        const usedComponents = Object.entries(shared)
          .filter(([type, component]) => component && componentConsumers[type]?.includes(platform))
          .map(([, component]) => component);

        const toInsert = split.map(({ contentFields }) => ({
          knowledge_asset_id: knowledgeAssetId,
          status: 'draft',
          generated_by: contentFields.generated_by || 'content-factory-v2',
          ...contentFields,
          ...(options[platform]?.formatHint === 'graphic' ? { format: 'image' } : {}),
          metadata: {
            ...(contentFields.metadata || {}),
            ...(options[platform]?.formatHint ? { autopilot_format: options[platform].formatHint } : {}),
            ...(usedComponents.length ? { component_refs: usedComponents.map((component) => component.id) } : {}),
          },
        }));

        const { data: inserted, error: insertError } = await supabase
          .from('content_assets')
          .insert(toInsert)
          .select();

        if (insertError) throw insertError;

        // Insert preserves array order for a single insert call, so we can
        // zip the inserted rows back up with their original media instructions.
        const mediaResults = await Promise.all(
          inserted.map((row, i) => attachMediaIfNeeded(row, split[i].media))
        );

        await Promise.all(usedComponents.flatMap((component) => inserted.map((row) => recordComponentUse(component.id, 'content_asset', row.id))));
        results.succeeded.push({
          platform,
          reusedComponents: usedComponents.map((component) => component.component_type),
          count: inserted.length,
          ids: inserted.map((r) => r.id),
          mediaErrors: mediaResults
            .map((r, i) => (r.ok ? null : { id: inserted[i].id, error: r.error }))
            .filter(Boolean),
        });
      } catch (err) {
        console.error(`Content factory failed for ${platform}:`, err);
        results.failed.push({ platform, error: err.message });
      }
    })
  );

  return results;
}

/**
 * Regenerate ONE existing content_assets row without touching any others.
 * Bumps the version and links back to the row it replaced, so history is
 * preserved (the old row's status is set to 'archived' rather than deleted).
 * If the regenerated row needs media (carousel/video), that's re-attached
 * too — old media rows stay put, pointing at the now-archived row, since
 * media_files.content_asset_id cascades on delete, not on archive.
 */
export async function regenerateOne(contentAssetId) {
  const supabase = createAdminClient();

  const { data: existing, error } = await supabase
    .from('content_assets')
    .select('*, knowledge_assets(*)')
    .eq('id', contentAssetId)
    .single();

  if (error || !existing) throw new Error('Content asset not found');

  // Founder posts store the real target platform in `platform` (so char
  // limits/UI filters work normally) and mark themselves via the
  // `founder_` asset_type prefix instead — so the generator to re-run has
  // to be resolved from asset_type first, falling back to platform for
  // every other row type.
  const generatorKey = existing.asset_type?.startsWith('founder_') ? 'founder' : existing.platform;
  const generator = GENERATORS[generatorKey];
  if (!generator) throw new Error(`No generator for: ${generatorKey}`);

  const asset = existing.knowledge_assets;
  // For founder posts, preserve the voice mode / context note that produced
  // the row being replaced, instead of silently falling back to defaults.
  const regenOptions = existing.metadata?.voiceMode
    ? { voiceMode: existing.metadata.voiceMode, founderContext: existing.metadata.founderContext }
    : {};
  const rows = await generator(asset, regenOptions);

  // A platform generator can return multiple rows (e.g. instagram returns
  // carousel + caption) — only replace the one matching this asset_type.
  const match = rows.find((r) => r.asset_type === existing.asset_type) || rows[0];
  const { contentFields, media } = splitMedia(match);

  const { data: inserted, error: insertError } = await supabase
    .from('content_assets')
    .insert({
      knowledge_asset_id: existing.knowledge_asset_id,
      status: 'draft',
      version: (existing.version || 1) + 1,
      regenerated_from: existing.id,
      generated_by: 'content-factory-v2-regenerate',
      ...contentFields,
    })
    .select()
    .single();

  if (insertError) throw insertError;

  await attachMediaIfNeeded(inserted, media);

  await supabase.from('content_assets').update({ status: 'archived' }).eq('id', existing.id);

  return inserted;
}

export { GENERATORS as CONTENT_FACTORY_PLATFORMS };
