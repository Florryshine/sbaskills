import test from "node:test";
import assert from "node:assert/strict";
import { canDeleteCommunityMessage } from "./message-utils.mjs";

test("students can delete only their own messages", () => {
  assert.equal(canDeleteCommunityMessage({ currentUserRole: "Student", currentUserName: "Ada", messageAuthor: "Ada" }), true);
  assert.equal(canDeleteCommunityMessage({ currentUserRole: "Student", currentUserName: "Ada", messageAuthor: "Tunde" }), false);
});

test("teachers can delete messages from other students", () => {
  assert.equal(canDeleteCommunityMessage({ currentUserRole: "Teacher", currentUserName: "Teacher", messageAuthor: "Tunde" }), true);
});

test("moderators can delete messages from any author", () => {
  assert.equal(canDeleteCommunityMessage({ currentUserRole: "Moderator", currentUserName: "Moderator", messageAuthor: "SBA Team" }), true);
});
