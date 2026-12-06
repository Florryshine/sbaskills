import sharp from 'sharp';
import { searchWikimediaMulti, searchPexelsMulti, searchPixabayMulti, downloadImageBuffer } from '@/lib/image-search';

/*
 * Resolves the `image` blocks the AI asked for into real pictures that the renderer can embed.
 *
 * Source order: Wikimedia Commons first (best chance of a labelled diagram), then Pexels and Pixabay
 * (no attribution needed). Every picture is re-encoded to a small JPEG so a note stays light, and the
 * credit is returned so the renderer can print it under the figure. A block whose picture cannot be
 * found is simply dropped: a note never shows an empty frame.
 */

const MAX_IMAGES_PER_PAGE = 1;

function blockedLicense(license) {
  return /\b(nc|nd)\b/i.test(String(license || '').replace(/[-_]/g, ' '));
}

export async function findPicture(query) {
  const candidates = [];
  const wiki = await searchWikimediaMulti(query, 3);
  wiki.filter((item) => !blockedLicense(item.license)).forEach((item) => candidates.push({ ...item, credit: `Wikimedia Commons, ${String(item.license || '').replace(/^See source.*/i, 'see source')}`.replace(/, $/, '') }));
  (await searchPexelsMulti(query, 2)).forEach((item) => candidates.push({ ...item, credit: `Photo: ${item.photographer}, Pexels` }));
  (await searchPixabayMulti(query, 2)).forEach((item) => candidates.push({ ...item, credit: `Photo: ${item.photographer}, Pixabay` }));

  for (const candidate of candidates) {
    try {
      const raw = await downloadImageBuffer(candidate.url);
      const { data, info } = await sharp(raw)
        .rotate()
        .resize({ width: 900, withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 78 })
        .toBuffer({ resolveWithObject: true });
      if (info.width < 300 || info.height < 200) continue;
      return { dataUri: `data:image/jpeg;base64,${data.toString('base64')}`, imgW: info.width, imgH: info.height, credit: candidate.credit };
    } catch {
      // try the next candidate
    }
  }
  return null;
}

export async function resolveImageBlocks(pages) {
  const resolved = [];
  for (const page of pages) {
    let used = 0;
    const sections = [];
    for (const section of page.sections) {
      if (section.type !== 'image') { sections.push(section); continue; }
      const query = String(section.query || '').replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!query || used >= MAX_IMAGES_PER_PAGE) continue;
      const picture = await findPicture(query);
      if (!picture) continue;
      used += 1;
      sections.push({ ...section, ...picture });
    }
    resolved.push({ ...page, sections });
  }
  return resolved;
}
