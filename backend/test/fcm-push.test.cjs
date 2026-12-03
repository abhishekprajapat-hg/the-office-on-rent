const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { buildFcmMessage } = require("../src/services/fcm.service");
const Subscription = require("../src/models/PushSubscription");

test("FCM message keeps the navigation URL and uses Android's high priority channel", () => {
  const payload = buildFcmMessage("device-token", {
    title: "New message",
    body: "Please reply",
    url: "/chat/123",
    data: { leadId: 42 },
  });
  assert.equal(payload.message.token, "device-token");
  assert.deepEqual(payload.message.notification, { title: "New message", body: "Please reply" });
  assert.deepEqual(payload.message.data, { url: "/chat/123", leadId: "42" });
  assert.equal(payload.message.android.priority, "HIGH");
  assert.equal(payload.message.android.notification.channel_id, "default");
});

test("FCM subscription needs no browser encryption keys", () => {
  const common = {
    userId: new mongoose.Types.ObjectId(),
    companyId: new mongoose.Types.ObjectId(),
    endpoint: "fcm-device-token",
  };
  assert.equal(new Subscription({ ...common, kind: "FCM" }).validateSync(), undefined);
  assert.ok(new Subscription({ ...common, kind: "WEB" }).validateSync());
});
