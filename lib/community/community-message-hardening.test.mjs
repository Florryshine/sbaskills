import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../../supabase/migrations/20261228020000_community_message_hardening.sql", import.meta.url),
  "utf8"
);

test("members cannot directly update message columns through table grants", () => {
  assert.match(migration, /revoke update on public\.community_messages from authenticated/);
  assert.match(migration, /drop policy if exists community_messages_update_own/);
  assert.match(migration, /drop policy if exists community_messages_moderate/);
});

test("message edits are restricted to the authenticated author and active room member", () => {
  assert.match(migration, /sender_id = auth\.uid\(\)[\s\S]*?public\.is_community_room_member\(room_id\)/);
  assert.match(migration, /edited_at = now\(\)/);
});

test("message removal checks author or server-side moderator role", () => {
  assert.match(migration, /v_message\.sender_id <> auth\.uid\(\) and not v_can_moderate/);
  assert.match(migration, /public\.community_room_role\(v_message\.room_id\) in \('teacher', 'moderator'\)/);
});
