declare module '*.mjs' {
  export const MAX_STORAGE_VIDEO_BYTES: number;
  export const STORAGE_AUDIO_BITRATE: number;

  export interface StorageEncodingInput {
    durationSeconds: number;
    width: number;
    height: number;
    maxBytes?: number;
    audioBitrate?: number;
  }

  export interface StorageEncodingResult {
    videoBitrate: number;
    audioBitrate: number;
    width: number;
    height: number;
    maxBytes: number;
    estimatedBytes: number;
  }

  export function calculateStorageEncoding(input: StorageEncodingInput): StorageEncodingResult;
}
