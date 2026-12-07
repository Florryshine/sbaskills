// lib/image-search.js
// Fetches MULTIPLE candidate images per query, unlike lib/image-engine.js's
// fetchStockImage() which returns just one (used for the blog hero image).
// No AI involved — these are free stock/educational image APIs.

import { rankByRelevance } from './image-relevance.mjs';

const PEXELS_API_KEY = process.env.PEXELS_API_KEY;
const PIXABAY_API_KEY = process.env.PIXABAY_API_KEY;

// Wikimedia requires a descriptive User-Agent identifying the app + contact.
// Missing/generic User-Agent is the most common reason requests get blocked.
const WIKIMEDIA_USER_AGENT =
  'ShineyBrainAcademy/1.0 (https://shineybrainacademy.com.ng; contact: sba.support@shineybrainacademy.com)';

async function rawSearchPixabayMulti(query, count = 3) {
  if (!PIXABAY_API_KEY) return [];
  try {
    const url = `https://pixabay.com/api/?key=${PIXABAY_API_KEY}&q=${encodeURIComponent(query)}&image_type=photo&orientation=horizontal&safesearch=true&per_page=${Math.max(count, 3)}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.hits || []).slice(0, count).map((hit) => ({
      url: hit.largeImageURL || hit.fullHDURL || hit.webformatURL,
      sourceUrl: hit.pageURL,
      title: hit.tags || '',
      tags: hit.tags || '',
      photographer: hit.user,
      source: 'pixabay',
      license: 'Pixabay License (free for commercial use, no attribution required)',
    }));
  } catch (err) {
    console.error('Pixabay search failed:', err.message);
    return [];
  }
}

async function rawSearchPexelsMulti(query, count = 3) {
  if (!PEXELS_API_KEY) return [];
  try {
    const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=landscape&per_page=${Math.max(count, 3)}`;
    const res = await fetch(url, { headers: { Authorization: PEXELS_API_KEY } });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.photos || []).slice(0, count).map((photo) => ({
      url: photo.src.large2x || photo.src.large || photo.src.original,
      sourceUrl: photo.url,
      title: photo.alt || '',
      tags: photo.alt || '',
      photographer: photo.photographer,
      source: 'pexels',
      license: 'Pexels License (free for commercial use, no attribution required)',
    }));
  } catch (err) {
    console.error('Pexels search failed:', err.message);
    return [];
  }
}

async function rawSearchWikimediaMulti(query, count = 4) {
  try {
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      generator: 'search',
      gsrnamespace: '6', // File namespace (images only)
      gsrsearch: query,
      gsrlimit: String(Math.max(count * 2, 8)), // over-fetch, some results won't have usable imageinfo
      prop: 'imageinfo',
      iiprop: 'url|extmetadata|user',
      iiurlwidth: '1200',
      origin: '*',
    });
    const url = `https://commons.wikimedia.org/w/api.php?${params.toString()}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': WIKIMEDIA_USER_AGENT, Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    const pages = data?.query?.pages ? Object.values(data.query.pages) : [];

    const results = [];
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      // Skip non-image files (svg diagrams are fine, but skip audio/video/pdf accidentally matched)
      const imgUrl = info.thumburl || info.url;
      if (!/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(imgUrl)) continue;

      results.push({
        url: imgUrl,
        sourceUrl: info.descriptionurl,
        title: page.title || '',
        tags: page.title || '',
        photographer: info.user || info.extmetadata?.Artist?.value?.replace(/<[^>]+>/g, '') || 'Unknown',
        source: 'wikimedia',
        license: info.extmetadata?.LicenseShortName?.value || 'See source page for license',
      });
      if (results.length >= count) break;
    }
    return results;
  } catch (err) {
    console.error('Wikimedia search failed:', err.message);
    return [];
  }
}

// ── Video search — same providers, same keys, video endpoints instead of
// photo endpoints. Used by the quote-loop feature for a real-footage
// background instead of a static photo. Both APIs return several render
// sizes per clip; we grab something close to a 720-ish square-friendly
// size so the quote-loop recorder isn't cropping from a giant 4K master.
export async function searchPexelsVideoMulti(query, count = 3) {
  if (!PEXELS_API_KEY) return [];
  try {
    const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=portrait&per_page=${Math.max(count, 3)}`;
    const res = await fetch(url, { headers: { Authorization: PEXELS_API_KEY } });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.videos || []).slice(0, count).map((video) => {
      // Pexels returns many render files per video — prefer something in
      // the ~720p range so the download stays small; fall back to the
      // smallest available file if nothing matches.
      const files = video.video_files || [];
      const preferred =
        files.find((f) => f.height && f.height <= 900 && f.height >= 480) ||
        files.sort((a, b) => (a.height || 9999) - (b.height || 9999))[0];
      return {
        url: preferred?.link,
        previewUrl: video.image,
        sourceUrl: video.url,
        photographer: video.user?.name,
        durationSeconds: video.duration,
        source: 'pexels',
        license: 'Pexels License (free for commercial use, no attribution required)',
      };
    }).filter((v) => v.url);
  } catch (err) {
    console.error('Pexels video search failed:', err.message);
    return [];
  }
}

async function rawSearchPixabayVideoMulti(query, count = 3) {
  if (!PIXABAY_API_KEY) return [];
  try {
    const url = `https://pixabay.com/api/videos/?key=${PIXABAY_API_KEY}&q=${encodeURIComponent(query)}&safesearch=true&per_page=${Math.max(count, 3)}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.hits || []).slice(0, count).map((hit) => {
      // Pixabay buckets renders as tiny/small/medium/large — medium is
      // the closest match to Pexels' ~720p pick above.
      const rendition = hit.videos?.medium || hit.videos?.small || hit.videos?.large || hit.videos?.tiny;
      return {
        url: rendition?.url,
        previewUrl: hit.userImageURL,
        sourceUrl: hit.pageURL,
        photographer: hit.user,
        durationSeconds: hit.duration,
        source: 'pixabay',
        license: 'Pixabay License (free for commercial use, no attribution required)',
      };
    }).filter((v) => v.url);
  } catch (err) {
    console.error('Pixabay video search failed:', err.message);
    return [];
  }
}

// Downloads an image URL into a Buffer so we can re-host it in our own storage
// (source CDNs can rate-limit hotlinking, and we want permanence for PDFs).
export async function downloadImageBuffer(url) {
  const res = await fetch(url, { headers: { 'User-Agent': WIKIMEDIA_USER_AGENT } });
  if (!res.ok) throw new Error(`Failed to download image: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// Ranked by relevance to the query: fetch a wider candidate pool, drop clear mismatches, return the best `count`.
export async function searchPixabayMulti(query, count = 3) {
  const pool = await rawSearchPixabayMulti(query, Math.min(40, Math.max(count, 1) * 4));
  return rankByRelevance(pool, query).slice(0, count);
}

// Ranked by relevance to the query: fetch a wider candidate pool, drop clear mismatches, return the best `count`.
export async function searchPexelsMulti(query, count = 3) {
  const pool = await rawSearchPexelsMulti(query, Math.min(40, Math.max(count, 1) * 4));
  return rankByRelevance(pool, query).slice(0, count);
}

// Ranked by relevance to the query: fetch a wider candidate pool, drop clear mismatches, return the best `count`.
export async function searchWikimediaMulti(query, count = 4) {
  const pool = await rawSearchWikimediaMulti(query, Math.min(40, Math.max(count, 1) * 4));
  return rankByRelevance(pool, query).slice(0, count);
}

// Ranked by relevance to the query: fetch a wider candidate pool, drop clear mismatches, return the best `count`.
export async function searchPixabayVideoMulti(query, count = 3) {
  const pool = await rawSearchPixabayVideoMulti(query, Math.min(40, Math.max(count, 1) * 4));
  return rankByRelevance(pool, query).slice(0, count);
}
