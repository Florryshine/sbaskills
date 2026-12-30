# SBA Community — architecture, deployment and operations

A real educational community inside Shiney Brain Academy: subject communities, threaded messaging with files and voice notes, moderation, notifications, and live audio lessons with raised hands. It uses the platform's existing stack (Next.js 14, Supabase/Postgres, Supabase Auth, Cloudflare R2, Vercel) and adds one self-hostable service for live audio (LiveKit).

> Status of verification (December 2026): database behaviour, RLS policies, library logic, LiveKit token minting and webhook verification are covered by automated tests that run against a real PostgreSQL engine (see "Testing"). Live **media** transport between real browsers and the mobile **UI on physical devices** were not testable in the build environment — see "What is not verified".

---

## 1. What was built

| Area | Delivered |
|---|---|
| Communities | General, Mathematics, English, Physics, Chemistry, Biology (seeded). Admin can add more (subject / course / cohort), open or approval-based joining, archive. |
| Channels | Per community: Announcements (tutors/admins only), General, Questions, Materials, Live Sessions. Admin can add channels, lock them, set slow mode, archive. |
| Messaging | Text, replies, flat threads, reactions, pins (max 10/channel), edits, soft-delete, hard-delete (staff), full-text search, unread counts, @mentions with autocomplete, follow thread. |
| Polls & voting | Tutors/admins create single- or multiple-choice polls in any channel (2–10 options, optional closing time, results after vote / always / when closed). Members vote once and may change their vote while the poll is open; staff close or reopen. Results are counted incrementally, never by scanning ballots. |
| Mentions | `@Name` (searchable), `@everyone` and `@Group name`. Mentions are highlighted in messages and counted in the unread badge. `@everyone` and `@Group` are **tutors/admins only** (enforced in the database) with a two-minute cooldown. Mention groups ("classes") are managed by staff; members join open groups themselves. |
| Attachments | Images (jpg/png/webp/gif, 5 MB), documents (pdf/doc/docx/ppt/pptx/xls/xlsx/txt/zip, 20 MB), voice notes (webm/mp4/ogg, 10 MB, recorded in-browser). Direct-to-R2 uploads via presigned PUT. |
| Live audio | Scheduled sessions, go-live/end, listeners join **muted** (`canPublish=false`), raise hand → host approves → mic enabled via LiveKit RoomService, speaker limit, revoke speaker, remove listener, listener cap, live chat, attendance with listened-minutes and peak listeners, recording via LiveKit Egress to R2 (needs Egress service). |
| Notifications | Replies, @mentions and followed threads → one row each in the existing `student_notifications` (dedupe key); clicking one opens the exact message (`?m=<id>`, highlighted). `@everyone` / `@Group` → chunked job (delivered immediately within a small budget, remainder finished by the job runner). Announcements / live reminders → chunked, idempotent fan-out job, opt-in by member preference. Unread badges come from a cheap per-user summary, not from per-event fan-out. |
| Moderation | Community moderators (promoted by staff) and platform tutors/admins. Remove/pin messages, mute (≤7 days for moderators), ban (≤30 days for moderators; staff longer), approve join requests, resolve reports, lock channels, audit trail (`community_mod_actions`). |
| Admin console | `/admin/community` (stats, communities, reports) and `/admin/community/[id]` (channels, members, messages, reports, live sessions). |
| Tutor tools | `/tutor/live` to schedule and run sessions and review attendance. |
| Student experience | `/community` directory, `/community/[slug]` landing, `/community/[slug]/c/[channel]` chat, `/community/[slug]/t/[messageId]` thread, `/community/live/[sessionId]` room. Mobile-first (drawer navigation, safe-area composer, 44 px touch targets). |

---

## 2. Architecture

```
Browser (Next.js client components)
  │  HTTPS  /api/community/**  (Next.js route handlers, user JWT → RLS applies)
  │  WSS    /realtime/v1       (Supabase Broadcast: per-channel nudge only, no DB work per message)
  │  HTTPS  presigned PUT      (files straight to Cloudflare R2)
  └  WSS    LiveKit            (audio media; token minted server-side)

Next.js route handlers ──► PostgreSQL (Supabase)
                            • all authorisation in RLS + SQL functions (SECURITY INVOKER)
                            • messages = bigint identity → keyset pagination, cheap unread counts
                            • cross-user counters maintained by triggers (table-owner context)
                            • fan-out jobs (service role) write student_notifications in chunks

LiveKit SFU (self-hosted single binary or LiveKit Cloud) ──► Egress (recording) ──► R2
```

### Design decisions and why

1. **Authorisation lives in Postgres.** Every table has RLS policies and every write goes through a `SECURITY INVOKER` SQL function that re-checks membership, bans, mutes and roles. The API layer never trusts the client and never needs the service role for member actions. This was proven with 41 database tests that try to forge messages, pins, reactions, memberships, reports and bans as different users (and as `anon`).

2. **Messages use `bigint generated always as identity`.** Newer-message checks are integer comparisons on `(channel_id, id desc)`. Unread counts are an index range scan capped at 100 rows — cheap even in a 50,000-member community.

3. **Realtime is a nudge, not the source of truth.** Supabase `postgres_changes` runs one authorisation query per change *per subscriber* (official docs), which scales with subscribers rather than writes — the exact "every user receives every event" pattern to avoid. Instead each open chat subscribes to a Broadcast channel for its own `channel_id` (no database access per message), and the client also fetches `after=<last id>` on reconnect, on tab focus and every 45 s. If Realtime is unavailable (`NEXT_PUBLIC_COMMUNITY_REALTIME=poll`) the app still works; it just refreshes by polling.

4. **No per-member fan-out for announcements.** A 50,000-member announcement as individual notification rows would cost ~50k rows per post. Announcements are surfaced by unread badges on the Announcements channel; an optional fan-out job exists for communities where members opt in (`notify_level = 'all'`), processed in chunks of 500 with a dedupe key.

5. **Author display name is snapshotted on the message.** The existing `profiles` policy only lets students read their own row, so author name/avatar are copied at insert time by a trigger; member/mention search goes through a scoped function that returns only id, display name and avatar of co-members. Emails and phone numbers are never exposed to students.

6. **Live audio = LiveKit.** Listeners join with `canPublish=false`; the host's approval flips the participant's permission through the RoomService API. Self-hosted LiveKit is a single Go binary (~€5/month VPS) and handles the 150→1,000 listener target on one node; LiveKit Cloud's free tier caps at 100 connections, below the first target, so it is not the default.

---

## 3. Database changes

Two migrations, both idempotent and non-destructive:

1. `supabase/migrations/20261230120000_community.sql` — the community itself.
2. `supabase/migrations/20261230130000_community_polls_mentions.sql` — polls & voting and the extended mentions. It adds four tables (`community_polls`, `community_poll_votes`, `community_mention_groups`, `community_mention_group_members`), two columns on `community_messages` (`mention_all`, `mention_group_ids`) and one on `community_mentions` (`user_name`), all with RLS; it extends `community_send_message`, the message view and the notification-job functions.

The first migration in detail: It creates 15 tables (all prefixed `community_`), one view, 53 functions, RLS policies, triggers and indexes, plus **one additive index on `profiles`** (`lower(full_name) text_pattern_ops`) for @mention autocomplete. No existing table is altered and no existing row is modified.

Tables: `communities`, `community_channels`, `community_members`, `community_bans`, `community_messages`, `community_reactions`, `community_mentions`, `community_thread_follows`, `community_channel_reads`, `community_reports`, `community_mod_actions`, `community_live_sessions`, `community_live_attendance`, `community_live_hands`, `community_notification_jobs`.

Integration with existing data:
- **New students** are auto-joined to communities flagged `auto_join_new_students` (General) by a trigger on `profiles` — the existing `handle_new_user` flow is untouched.
- **Existing students** are joined lazily the first time they open the community list (General is auto-joined there too). Optional one-off backfill for every existing student, run as service role:
  `select public.community_backfill_default_memberships(2000);` (repeat until it returns 0).
- **Notifications** use the existing `student_notifications` table and its dedupe index, so the existing `NotificationBell` shows community alerts without changes.

Apply both with the Supabase CLI (`supabase db push`, in filename order) or paste them into the SQL editor one after the other. Re-running them is safe.

---

## 4. Environment variables

Add to Vercel (and `.env.local`):

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | already present | database, auth, service-role fan-out |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL` | for attachments | presigned uploads (same bucket settings the video engine uses) |
| `R2_S3_ENDPOINT` | optional | jurisdiction-specific endpoint |
| `NEXT_PUBLIC_COMMUNITY_REALTIME` | optional (`broadcast`) | set to `poll` to disable Realtime |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | for live audio | mint tokens; without them the live pages say "not configured" |
| `LIVEKIT_RECORDING_BUCKET`, `LIVEKIT_RECORDING_ACCESS_KEY`, `LIVEKIT_RECORDING_SECRET_KEY`, `LIVEKIT_RECORDING_ENDPOINT`, `LIVEKIT_RECORDING_PUBLIC_BASE_URL` | for recording | Egress output to R2 |

Secrets stay server-side; only the Supabase anon URL/key and the realtime mode are public.

---

## 5. Deployment

### 5.1 Vercel (existing deployment)
1. Apply the migration.
2. Add the environment variables above and deploy. No new Vercel configuration is needed (no cron: fan-out jobs run from admin/tutor actions and are chunked).
3. `middleware.js` now requires sign-in for `/community/*`.

### 5.2 Cloudflare R2 (attachments)
Create an API token with Object Read & Write on the bucket, use the S3 API credentials, and serve files through the bucket's public domain (custom domain or `r2.dev`). Files are stored under `community/<communityId>/<yyyy>/<mm>/<uuid>.<ext>` — unguessable paths, public URLs. See "Security notes" for the privacy trade-off.

### 5.3 LiveKit (live audio)
**Self-hosted (recommended):** one small VPS (e.g. Hetzner CX22-class, ~€5/month) or an Oracle Always Free instance:

```bash
# 1) Install (Docker or the release binary). Minimal livekit.yaml:
port: 7880
rtc:
  tcp_port: 7881
  port_range_start: 50000
  port_range_end: 60000
turn:
  enabled: true
  domain: live.example.com
  tls_port: 5349
keys:
  sba:            # LIVEKIT_API_KEY
    secret: "<long-random>"   # LIVEKIT_API_SECRET
    permissions:
      roomCreate: true
      roomList: true
      roomRecord: true
# 2) Put a TLS reverse proxy (Caddy / nginx) in front for wss://live.example.com
# 3) Set LIVEKIT_URL=wss://live.example.com, LIVEKIT_API_KEY=sba, LIVEKIT_API_SECRET=...
```

**Recording (optional):** run `livekit-egress` on the same host (it needs Redis and the Chrome runtime for room-composite egress) with `storage:` pointing at the R2 bucket, then set the `LIVEKIT_RECORDING_*` variables and add `https://<your-app>/api/community/live/webhook` to the Egress `webhook` config. Recording stays disabled (buttons hidden) until those variables exist.

**Version compatibility (important):** the server SDK used here (`livekit-server-sdk` 2.21.0) issues tokens that older LiveKit servers reject — a v1.9.1 node answers `401 invalid token: proto: unknown field "tags"` to every join. This build was verified against **LiveKit server v1.14.1** (current release, December 2026); keep the server at or above that and upgrade the server before or together with the SDK.

**How rooms are created:** the Next.js API creates every room server-side (`RoomService.CreateRoom`) with `maxParticipants = listener_cap + max_speakers + 5`, *before* issuing a join token. Join tokens carry **no room configuration**, so a browser can never auto-create an uncapped room; if room creation fails, the token endpoint answers `503 live_unavailable` and no token is issued.

**Capacity planning (audio-only, Opus speech preset ≈ 24 kbps per listener):** 150 listeners ≈ 3.6 Mbps outbound; 1,000 listeners ≈ 24 Mbps outbound per speaker stream. A single 2-vCPU node handles several hundred audio listeners; for 1,000+ add a second node with Redis (LiveKit's documented multi-node mode). These are bandwidth calculations, not measured limits — run a load test before announcing 1,000-seat sessions.

---

## 6. Running costs (USD, list prices, December 2026)

| Component | Free tier | Paid when… |
|---|---|---|
| Supabase (database, auth, realtime) | 500 MB DB, 5 GB egress, **200 concurrent Realtime connections**, 100 msg/s | Pro $25/mo (8 GB DB, 10,000 Realtime connections) once >200 chats are open simultaneously or the DB grows past 500 MB |
| Vercel Hobby | 100 GB bandwidth, 1 M function invocations, 300 s function limit | Pro $20/mo for commercial use / higher limits |
| Cloudflare R2 (attachments, recordings) | 10 GB storage, 1 M writes, 10 M reads, **zero egress** | $0.015/GB-month beyond 10 GB |
| LiveKit self-hosted | — (Oracle Always Free, capacity permitting) | ~€5/month VPS (flat, covers 150→~1,000 listeners) |
| LiveKit Cloud (alternative) | 5,000 participant-min but **100 concurrent connections** | $50/month "Ship" plan |
| Cloudflare Calls (alternative) | 1,000 GB/month egress free (≈46 sessions of 1,000 listeners) | $0.05/GB beyond |

**Realistic monthly cost at launch: $0 + the LiveKit VPS (~€5).** Message volume assumptions: 1,000 active users × 30 messages/day × ~300 bytes ≈ 9 MB/day ≈ 270 MB/month before indexes — within the 500 MB free database for the first months; plan the Pro upgrade when `pg_database_size` approaches 400 MB.

---

## 7. Security notes

- **Anon has nothing.** All community tables, the message view and every `community_*` function are revoked from `anon` and `PUBLIC`.
- **Students cannot** read other students' profiles (unchanged), read messages of communities they have not joined, write messages/pins/reactions/read-state as someone else, change their own membership role or status, approve themselves, resolve reports, ban/mute anyone, or touch the notification jobs.
- **Moderators cannot** promote moderators or ban staff; mutes ≤ 7 days, bans ≤ 30 days.
- **Staff-only:** announcements, live session management, channel locking, hard-delete, recording.
- **Attachments** must be `https://` and start with this community's R2 prefix (`R2_PUBLIC_BASE_URL/community/<id>/`) — enforced in the API and again by the database trigger. Files are public-by-URL (unguessable UUID paths). If stricter privacy is required later, serve R2 through a Worker that checks the session (no schema change needed).
- **Live tokens** are minted server-side with 6-hour LiveKit JWTs; listeners cannot publish (`canPublish: false`), and only the host's approval flips that through `RoomService.UpdateParticipant` (verified against a real LiveKit server). Tokens carry no room configuration, so a client cannot create rooms itself; rooms are created server-side with the session's cap and the endpoint fails closed if that fails. Webhook requests are verified with the LiveKit signing key (`TokenVerifier`), and a forged-secret token is rejected (tested).
- **XSS:** message content is always rendered as React text nodes; only `https?://` URLs become links (`rel="noopener noreferrer nofollow"`); no HTML is ever injected.
- **Rate limits** in SQL: slow mode per channel, 10 messages/minute per user, advisory locks against double-submit.
- **Audit trail:** every moderation action is written to `community_mod_actions`.

---

## 8. Performance notes

- Keyset pagination on `(channel_id, id desc)`; page size capped at 100; `Load older messages` fetches the next page.
- Unread summary = one capped index count per channel the user belongs to (≤ 100 rows each), refreshed every 60 s while the tab is visible, never via per-event writes.
- Realtime = one Broadcast subscription per open chat, no database access per message; catch-up fetches only `id > last`.
- Full-text search uses a generated `tsvector` column with a GIN index (`websearch_to_tsquery`), offset capped at 500.
- Member search uses the new `profiles(lower(full_name) text_pattern_ops)` index.
- Cross-user counters (`reply_count`, `last_message_id`, live attendance peaks) are maintained by triggers so RLS never blocks them and no extra round-trips are needed.

---

## 9. Testing

```bash
npm run test:community
```

**72 automated tests — all passing** (`npm run test:community`; run with `--test-concurrency=2` on a small machine):

- **53 database tests** run both real migrations against PostgreSQL (PGlite/WASM) with Supabase-shaped roles and `auth.uid()`: access control (anon, outsiders, pending members, forging attempts), messaging (send/edit/delete/threads/reactions/pins/mentions/follow/unread/pagination/search/rate limits/attachments/live-chat gating), moderation, live sessions, notification jobs, **polls** (staff-only creation, validation, one ballot per member, changing a vote, multiple choice, results visibility, closed and auto-closed polls, private ballots, immutability of questions and counts) and **mentions/groups** (name snapshots for highlighting, the ten-mention cap enforced in SQL, `@everyone` and `@Group` restricted to staff with cooldown, group management and membership rules, unread mention badges, the mass-mention job audience and its batch budget, service-only job functions).
- **19 library tests** cover validation, the message tokenizer (links, people, `@everyone`, groups), error mapping, the service layer, notification titles and links, the mass-mention job payload, LiveKit tokens and webhook verification, and R2 signing.

CI: `.github/workflows/community-tests.yml`.

**End-to-end in a real browser** (headless Chromium, 393×851 phone viewport and desktop) against the real Next.js app, a Supabase-compatible local stack (`scripts/community/local-stack.mjs`, same PostgreSQL engine, same migration and RLS) and a real **LiveKit v1.14.1** server:

| Journey | Result |
|---|---|
| Log in → community directory → discover → join | ✅ |
| Unread badges across two users (2 → 0 after reading) | ✅ |
| Send a message; reply with quoted preview; thread page on mobile | ✅ |
| Reactions visible to the other user; search | ✅ |
| Admin console (stats, tables); promote a member to moderator (audited); moderator tools appear for that member | ✅ |
| Tutor schedules a session → "Go live" | ✅ (refused with a clear message when LiveKit is unconfigured; room created on the SFU when configured) |
| Host joins the live room; listener joins muted (`canPublish: false`); listener receives the host's audio track | ✅ verified in the SFU logs |
| Listener raises hand → host sees the queue → approves → SFU flips `can_publish` → listener's microphone turns on and the host receives the listener's audio | ✅ verified with synthetic microphones |
| Host revokes → permission removed, listener muted | ✅ |
| Attendance recorded (`seconds_listened`, `was_speaker`) | ✅ |
| Tutor creates a poll; student votes from a phone layout; results shown after voting | ✅ |
| Tutor creates a mention group; student joins | ✅ |
| Group mention through the composer, highlighted in the message | ✅ |
| Notification "X mentioned …" → opens that exact message, highlighted | ✅ |
| `@everyone` highlighted and notified; a student calling the API directly is refused (403) | ✅ |
| Second mass mention by the same tutor within two minutes refused (429) | ✅ |

The existing `admin-api-auth` regression test also covers the new admin routes (every route under `app/api/admin/community` calls `requireAdminApi()`).

---

## 10. What is not verified / limitations

- **Live audio was verified with synthetic microphones on one machine**, against a real LiveKit v1.14.1 server: signalling, join, the permission flip on approval, and audio publish → SFU → subscribe all worked. **Not verified:** real phone microphones and speakers, mobile networks, NAT/TURN traversal (a local test never leaves the host), backgrounding the app mid-lesson, and Android Chrome specifically. Run a two-phone smoke test through your real `wss://` endpoint before the first lesson.
- **Recording** (Egress) was not exercised end to end — it needs the Egress service, Redis and object storage; see §5.3.
- **Listener capacity** figures are bandwidth arithmetic, not load-test results.
- **Mobile UI** was exercised in a headless browser at a phone viewport (393×851), not on physical Android devices; run through the key journeys on a low-end Android phone before launch.

- **Supabase Realtime free tier** caps concurrent connections at 200; beyond that, chats fall back to polling automatically (45 s catch-up) until the Pro plan or a self-hosted realtime gateway is added.
- **Attachments are public-by-URL** (unguessable). Add an authenticating Worker in front of R2 if that is not acceptable.
- **Announcement fan-out** to every member is deliberately not automatic; use the admin "Run notification jobs" button or a scheduled trigger once you are on a plan that allows per-minute cron.
- **Database size**: 1,000 DAU posting daily will approach the 500 MB free limit within months; monitor `pg_database_size()` and plan the Pro upgrade.

---

## 11. Pre-existing issues found while integrating (not changed)

These are outside the community work and were left untouched; they deserve a separate fix:

- `app/api/admin/notebook-studio/generate-batch/route.js` is a 455-line `POST` handler with **no server-side admin check**. It is the only route that fails the repository's own `tests/admin-api-auth.test.mjs`. Add `requireAdminApi()` as the other admin routes do.
- The repository tracks build output (`.next/` is committed). Build artifacts should be ignored, not versioned.
- `components/NotificationBell.js` subscribed to `postgres_changes` in a way that throws "cannot add postgres_changes callbacks after subscribe()"; it is now wrapped so the bell keeps working through a visible-tab refresh, but the realtime subscription itself still needs a proper fix.

---

## 12. Polls and mentions — behaviour notes

- **Who may do what.** Creating, closing and reopening polls: tutors and administrators. Voting: any active member. `@everyone` and `@Group`: tutors and administrators, at most once per tutor per community every two minutes. Students who send the literal text "@everyone" get plain text — no highlight, no notification.
- **Ballots** are private (a member can only read their own row) and anonymous in results; only per-option counts are shown. Counts are updated incrementally by a trigger, so a poll in a 50,000-member community costs the same as a small one to display.
- **Closing.** A poll with a closing time closes itself; the stored status is left as-is and the state shown to members is computed from the time. Staff can also close or reopen manually.
- **Groups** are per community (at most 50, names unique within the community). Open groups are joined with one tap; approval groups create a request that staff approve. Staff can also add or remove members directly. Deleting a group does not alter old messages; they simply stop highlighting that group's name.
- **Mass-mention notifications** are queued as a `mention` job and processed inside the request for up to 4 batches of 500 recipients. Members whose notification level is "Nothing" are skipped. In communities larger than that, the remainder is delivered the next time the job runner runs (`POST /api/admin/community/jobs` as an administrator, or a scheduled call once a plan with cron is available).
- **New API endpoints:** `POST /api/community/channels/[channelId]/polls`, `POST /api/community/polls/[pollId]/vote`, `POST /api/community/polls/[pollId]/status`, `GET|POST /api/community/communities/[communityId]/groups`, `PATCH|DELETE /api/community/groups/[groupId]`, `POST /api/community/groups/[groupId]/join|leave|members`. No new environment variables.
