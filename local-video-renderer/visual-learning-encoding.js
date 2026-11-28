// Shared storage-safe encoding policy for Visual Learning MP4 exports.
// Supabase's lesson-videos bucket currently rejects objects larger than 50 MiB.
// Keep a deliberate margin so metadata/container overhead cannot cross that limit.
export const MAX_STORAGE_VIDEO_BYTES = 44 * 1024 * 1024;
export const STORAGE_AUDIO_BITRATE = 96_000;

export function calculateStorageEncoding({
  durationSeconds,
  width,
  height,
  maxBytes = MAX_STORAGE_VIDEO_BYTES,
  audioBitrate = STORAGE_AUDIO_BITRATE,
}) {
  const duration = Number(durationSeconds);
  const sourceWidth = Math.round(Number(width));
  const sourceHeight = Math.round(Number(height));
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('A positive video duration is required for storage encoding.');
  if (!Number.isFinite(sourceWidth) || sourceWidth < 2 || !Number.isFinite(sourceHeight) || sourceHeight < 2) {
    throw new Error('Valid source video dimensions are required for storage encoding.');
  }
  if (!Number.isFinite(maxBytes) || maxBytes < 1024 * 1024) throw new Error('The storage size budget must be at least 1 MiB.');

  // Reserve 6% for MP4/container variance and 16 kbps for muxing overhead.
  const totalBitsPerSecond = (maxBytes * 8) / duration;
  const videoBitrate = Math.floor((totalBitsPerSecond - audioBitrate - 16_000) * 0.94);
  if (videoBitrate < 100_000) {
    throw new Error(`Video duration (${Math.round(duration)}s) is too long to fit the storage budget at a usable bitrate.`);
  }

  // Preserve full resolution when bitrate allows; reduce the long edge for
  // very long episodes rather than producing a huge file that cannot upload.
  const maxLongEdge = videoBitrate >= 950_000 ? Math.max(sourceWidth, sourceHeight)
    : videoBitrate >= 600_000 ? 1280
      : videoBitrate >= 350_000 ? 960 : 640;
  const scale = Math.min(1, maxLongEdge / Math.max(sourceWidth, sourceHeight));
  const outputWidth = Math.max(2, Math.floor((sourceWidth * scale) / 2) * 2);
  const outputHeight = Math.max(2, Math.floor((sourceHeight * scale) / 2) * 2);

  return {
    videoBitrate,
    audioBitrate,
    width: outputWidth,
    height: outputHeight,
    maxBytes,
    estimatedBytes: Math.ceil(((videoBitrate + audioBitrate + 16_000) * duration) / 8 / 0.94),
  };
}
