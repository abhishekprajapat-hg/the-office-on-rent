const test = require("node:test");
const assert = require("node:assert/strict");
const { ensureHttpUrl } = require("../src/services/chatRoom.service");

test("chat media accepts this CRM's own upload paths", () => {
  assert.equal(ensureHttpUrl("/api/uploads/files/chat/1733123-photo.jpg"), "/api/uploads/files/chat/1733123-photo.jpg");
  assert.equal(ensureHttpUrl("https://example.com/a.png"), "https://example.com/a.png");
});

test("chat media still refuses other paths and schemes", () => {
  for (const bad of ["/etc/passwd", "/api/uploads/files/chat/../../x", "/api/uploads/files/chat/a/b.jpg", "javascript:alert(1)", "ftp://x/y", "file:///tmp/a", "not a url"]) {
    assert.throws(() => ensureHttpUrl(bad), (e) => e.statusCode === 400, bad);
  }
});
