import test from "node:test";
import assert from "node:assert/strict";
import { toggleReaction, addReply, togglePinned } from "./message-utils.mjs";

test("toggleReaction adds and removes the current user's reaction", () => {
  const message = { id: "m1", reactions: [] };
  const reacted = toggleReaction(message, "👍", "student-1");
  assert.deepEqual(reacted.reactions, [{ emoji: "👍", userIds: ["student-1"] }]);
  const removed = toggleReaction(reacted, "👍", "student-1");
  assert.deepEqual(removed.reactions, []);
});

test("toggleReaction groups users under the same emoji", () => {
  const message = { id: "m1", reactions: [{ emoji: "❤️", userIds: ["student-1"] }] };
  const result = toggleReaction(message, "❤️", "student-2");
  assert.deepEqual(result.reactions, [{ emoji: "❤️", userIds: ["student-1", "student-2"] }]);
});

test("addReply appends a reply without mutating the original message", () => {
  const message = { id: "m1", replies: [] };
  const result = addReply(message, { id: "r1", text: "Good point", author: "You" });
  assert.equal(result.replies.length, 1);
  assert.equal(message.replies.length, 0);
  assert.equal(result.replies[0].text, "Good point");
});

test("togglePinned switches a message's pinned state", () => {
  assert.equal(togglePinned({ id: "m1", pinned: false }).pinned, true);
  assert.equal(togglePinned({ id: "m1", pinned: true }).pinned, false);
});
