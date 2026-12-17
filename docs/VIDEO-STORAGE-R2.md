# Cloudflare R2 media storage

SBA's shared media storage adapter stores durable media in Cloudflare R2 by default. R2 uses one configured bucket (`sbavideo`) with object prefixes separating videos, images, narration, music, character assets and other media. Supabase remains the application database for scripts, lesson content, job queues, statuses, users and media metadata.

`VIDEO_STORAGE_PROVIDER` defaults to `r2`. Supabase Storage and Cloudinary remain explicit compatibility providers only; they are not automatic fallbacks for new media uploads.

## Required environment variables

Set these as server-side secrets in Vercel and in any environment that runs a video worker:

- `VIDEO_STORAGE_PROVIDER=r2`
- `R2_ACCOUNT_ID` — Cloudflare account ID (not the API token value).
- `R2_ACCESS_KEY_ID` — S3 Access Key ID.
- `R2_SECRET_ACCESS_KEY` — S3 Secret Access Key.
- `R2_BUCKET_NAME=sbavideo`
- `R2_PUBLIC_BASE_URL` — HTTPS base URL that serves objects from this bucket, with no trailing slash.

Optional:

- `R2_S3_ENDPOINT` — override the default S3 endpoint only when the bucket uses a jurisdiction-specific endpoint. The default endpoint is `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`.

Do not set the Cloudflare API token value as the S3 secret. The S3 client uses the Access Key ID and Secret Access Key pair.

## Public media delivery prerequisite

The bucket can remain private while being prepared, but SBA stores durable public media URLs in `media_files` and video-job records
that browser players can request directly. Therefore, before switching production uploads to R2, configure a Cloudflare R2 custom domain (recommended) or another stable public delivery URL for this bucket and set `R2_PUBLIC_BASE_URL` to that origin. The temporary `r2.dev` URL is suitable for the initial smoke test but is rate-limited and should not be the long-term production delivery domain.

Do not use a short-lived presigned URL as the stored `video_url`: it expires and would break existing lesson
and social-media playback later. Do not enable the temporary `r2.dev` URL for permanent production use.

## Safety and migration behavior

- New media uploads use R2 by default. Set `VIDEO_STORAGE_PROVIDER=supabase` only for an intentional legacy compatibility deployment.
- R2 upload errors fail the render job; they never silently fall back to Supabase.
- Existing Supabase URLs and stored metadata are not rewritten or deleted.
- Video workers continue using `uploadFinalVideo`; carousel, hero-image and Notebook Studio image paths use `uploadStoredAsset`. Both resolve the same provider and R2 bucket.
- Whiteboard, Zach 3D, Stick Figure, Character, upstream Template and Auto Story GitHub Actions renderers explicitly select R2; a missing R2 secret fails early.
- New carousel, hero and Notebook Studio image uploads use R2 when selected. Existing Supabase media URLs and objects remain intact; editing an old carousel background creates/updates its new provider-backed object without migrating the rest of the library.
- The storage adapter verifies the returned public URL with an HTTP HEAD request before the caller marks a render ready.

## Focused test

Run `npm run test:video-storage` to test provider selection, R2 SigV4 request construction,
public URL generation, image and video uploads, signed object deletion, upload failure behavior, and the existing Supabase/Cloudinary contracts.

## Platform-wide storage boundary

- **Cloudflare R2:** finished MP4s, generated still images, narration, music, character/3D assets, thumbnails and other durable binary media.
- **Supabase Postgres:** lesson scripts, scene instructions, prompts, job queues, statuses, ownership, configuration and metadata including the R2 object key and public URL.
- Never store a new media binary in a Postgres row or Supabase Storage as a silent fallback. Keep existing Supabase media readable during migration; do not bulk-delete or rewrite historical objects without a verified copy.
