# Superseded migrations

These three files (2026-12-28) describe an abandoned first draft of the
community schema (`community_rooms`, uuid `community_messages`, ...) that was
replaced two days later by the current design in
`20261230120000_community.sql` (channels, bigint message ids).

Nothing in the application references the old design (verified by grep for
`community_rooms`). Keeping both in the active migrations folder makes every
fresh database fail: the later migration's `create table if not exists
public.community_messages (id bigint ...)` is a no-op against the legacy
uuid-typed table, and its foreign keys (`community_reactions.message_id
bigint references community_messages(id)`) then fail with
"foreign key constraint ... cannot be implemented" — exactly what broke the
Community tests workflow on a clean checkout.

They are kept here for history, but are no longer applied. Production never
recorded them (the current schema applies cleanly there), so re-running the
active migration set is safe.

If your database really does carry the legacy tables (community_rooms etc.),
they are unused by the application and can be dropped after review.
