import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../../supabase/migrations/20261228010000_community_core.sql", import.meta.url),
  "utf8"
);

test("community schema supports large configurable rooms and cursor pagination", () => {
  assert.match(migration, /max_members integer not null default 50000/);
  assert.match(migration, /max_members between 1 and 200000/);
  assert.match(migration, /community_messages_room_cursor_idx/);
});

test("community writes are protected by authenticated membership policies", () => {
  assert.match(migration, /create policy community_messages_insert[\s\S]*?sender_id = auth\.uid\(\)/);
  assert.match(migration, /public\.is_community_room_member\(room_id\)/);
  assert.match(migration, /create policy community_memberships_admin_manage[\s\S]*?public\.is_admin\(\)/);
});

test("invite records do not store raw phone numbers", () => {
  assert.match(migration, /target_phone_hash text/);
  assert.doesNotMatch(migration, /target_phone\s+text/i);
});

test("seed rooms are idempotent", () => {
  assert.match(migration, /on conflict \(slug\) do nothing/);
});
