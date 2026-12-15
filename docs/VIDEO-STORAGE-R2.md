# Cloudflare R2 media storage

SBA's shared media storage adapter supports images and finished videos through Supabase, Cloudinary, and Cloudflare R2. R2 uses one configured bucket (`sbavideo`) with distinct object prefixes for videos, carousel slides, notebook pages and hero images.
R2 is opt-in: existing deployments continue using Supabase until `VIDEO_STORAGE_PROVIDER=r2`
is explicitly configured.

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

- New uploads use R2 only when `VIDEO_STORAGE_PROVIDER=r2` is explicitly set.
- R2 upload errors fail the render job; they never silently fall back to Supabase.
- Existing Supabase URLs and stored metadata are not rewritten or deleted.
- Video workers continue using `uploadFinalVideo`; carousel, hero-image and Notebook Studio image paths use `uploadStoredAsset`. Both resolve the same provider and R2 bucket.
- Whiteboard's GitHub Actions renderer explicitly receives the R2 secrets; a missing R2 secret fails early when the selected provider is `r2`.
- New carousel, hero and Notebook Studio image uploads use R2 when selected. Existing Supabase media URLs and objects remain intact; editing an old carousel background creates/updates its new provider-backed object without migrating the rest of the library.
- The storage adapter verifies the returned public URL with an HTTP HEAD request before the caller marks a render ready.

## Focused test

Run `npm run test:video-storage` to test provider selection, R2 SigV4 request construction,
public URL generation, image and video uploads, signed object deletion, upload failure behavior, and the existing Supabase/Cloudinary contracts.
