import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(
  new URL("../../supabase/migrations/20261228030000_community_rpc_grants.sql", import.meta.url),
  "utf8"
);

test("community security-definer RPCs are not callable by anon or PUBLIC", () => {
  for (const fn of [
    "is_community_room_member(uuid)",
    "community_room_role(uuid)",
    "join_community_room(uuid)",
    "edit_community_message(uuid, text, jsonb)",
    "remove_community_message(uuid)"
  ]) {
    assert.match(sql, new RegExp("revoke all on function public\\." + fn.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&") + " from public, anon", "i"));
  }
});

test("capacity trigger function is not exposed as an RPC", () => {
  assert.match(sql, /revoke all on function public\.enforce_community_room_capacity\(\) from public, anon, authenticated/i);
});
