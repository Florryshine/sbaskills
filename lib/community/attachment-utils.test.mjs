import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedCommunityAttachment, formatAttachmentSize } from "./attachment-utils.mjs";

test("allows supported images and documents up to 10 MB", () => {
  for (const type of ["image/png", "image/jpeg", "application/pdf", "text/plain", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]) {
    assert.equal(isAllowedCommunityAttachment({ type, size: 1024 }), true);
  }
});

test("rejects unsupported types and files larger than 10 MB", () => {
  assert.equal(isAllowedCommunityAttachment({ type: "application/zip", size: 100 }), false);
  assert.equal(isAllowedCommunityAttachment({ type: "image/png", size: 10 * 1024 * 1024 + 1 }), false);
});

test("formats attachment sizes", () => {
  assert.equal(formatAttachmentSize(512), "512 B");
  assert.equal(formatAttachmentSize(1536), "1.5 KB");
});
