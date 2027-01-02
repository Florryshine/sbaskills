// Lightweight, browser-native media optimization for SBA Community.
// Compression runs before requesting a presigned R2 upload URL.
export const COMMUNITY_IMAGE_MAX_DIMENSION = 1280;
export const COMMUNITY_IMAGE_WEBP_QUALITY = 0.48;
export const COMMUNITY_VOICE_BITRATE = 20_000;

export function isCompressibleCommunityImage(file) {
  return Boolean(file && /^image\/(jpeg|png|webp|avif)$/i.test(file.type || ''));
}

// Animated formats must never pass through createImageBitmap + canvas: that
// pipeline can silently flatten them to their first frame. Keep animated
// stickers intact; static sticker images use the same WebP optimization as photos.
export async function isAnimatedCommunityImage(file) {
  const type = String(file?.type || '').toLowerCase();
  if (type === 'image/gif') return true; // Preserve GIF animation (and avoid risky re-encoding).
  if (type !== 'image/png' && type !== 'image/apng' && type !== 'image/webp') return false;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const signature = new TextDecoder('ascii').decode(bytes);
    if ((type === 'image/png' || type === 'image/apng') && signature.includes('acTL')) return true;
    if (type === 'image/webp' && (signature.includes('ANIM') || signature.includes('ANMF'))) return true;
  } catch {
    // If the file cannot be inspected, preserve it rather than risk flattening.
    return true;
  }
  return false;
}

export function getCommunityImageDimensions(width, height, maxDimension = COMMUNITY_IMAGE_MAX_DIMENSION) {
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  const scale = Math.min(1, maxDimension / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export async function compressCommunityImage(file, {
  createBitmap = (...args) => createImageBitmap(...args),
  createCanvas = () => document.createElement('canvas'),
  quality = COMMUNITY_IMAGE_WEBP_QUALITY,
  maxDimension = COMMUNITY_IMAGE_MAX_DIMENSION,
} = {}) {
  if (!isCompressibleCommunityImage(file) || typeof createBitmap !== 'function') return file;\n  if (await isAnimatedCommunityImage(file)) return file;
  let bitmap;
  try {
    bitmap = await createBitmap(file);
    const dimensions = getCommunityImageDimensions(bitmap.width, bitmap.height, maxDimension);
    const canvas = createCanvas();
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, dimensions.width, dimensions.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
    if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file;
    const baseName = String(file.name || 'community-image').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.webp`, { type: 'image/webp', lastModified: Date.now() });
  } catch {
    // Keep the original if a browser cannot decode/encode this particular image.
    return file;
  } finally {
    bitmap?.close?.();
  }
}

// Record mono voice notes using Opus where available. At 20 kbps, a two-minute
// note is about 300 KB before container overhead, without depending on a server.
export function startCompressedVoiceRecording({
  mediaDevices = globalThis.navigator?.mediaDevices,
  MediaRecorderImpl = globalThis.MediaRecorder,
} = {}) {
  if (typeof MediaRecorderImpl === 'undefined' || !mediaDevices?.getUserMedia) {
    throw new Error('Voice notes are not supported in this browser.');
  }
  let recorder;
  let stream;
  let stopped;
  const chunks = [];
  const start = async () => {
    stream = await mediaDevices.getUserMedia({
      audio: { channelCount: { ideal: 1 }, sampleRate: { ideal: 16000 }, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((value) => MediaRecorderImpl.isTypeSupported(value)) || '';
    const options = { audioBitsPerSecond: COMMUNITY_VOICE_BITRATE, ...(mime ? { mimeType: mime } : {}) };
    try {
      recorder = new MediaRecorderImpl(stream, options);
    } catch {
      // Some mobile browsers reject explicit bitrate or codec options.
      recorder = new MediaRecorderImpl(stream);
    }
    recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
    stopped = new Promise((resolve) => { recorder.onstop = resolve; });
    recorder.start(250);
    return { mime: recorder.mimeType || mime || 'audio/webm' };
  };
  const stop = async () => {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (stopped) await stopped;
    stream?.getTracks().forEach((track) => track.stop());
    return new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
  };
  const cancel = () => {
    try { if (recorder && recorder.state !== 'inactive') recorder.stop(); } catch { /* noop */ }
    stream?.getTracks().forEach((track) => track.stop());
  };
  return { start, stop, cancel, get mimeType() { return recorder?.mimeType || ''; } };
}
