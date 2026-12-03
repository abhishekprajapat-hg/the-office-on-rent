const fs = require("fs");
const axios = require("axios");
const { JWT } = require("google-auth-library");
const logger = require("../config/logger");

const credentialFile = String(process.env.FCM_SERVICE_ACCOUNT_FILE || "").trim();
let credentials = null;
try {
  if (credentialFile) {
    credentials = JSON.parse(fs.readFileSync(credentialFile, "utf8"));
    if (credentials.type !== "service_account" || !credentials.project_id || !credentials.client_email || !credentials.private_key) {
      throw new Error("Invalid FCM service account file");
    }
  }
} catch (error) {
  credentials = null;
  logger.warn({ error: error.message, message: "Android push credentials could not be loaded" });
}

const auth = credentials
  ? new JWT({
    email: credentials.client_email,
    key: credentials.private_key,
    scopes: ["https://www.googleapis.com/auth/firebase.messaging"],
  })
  : null;

const isFcmConfigured = () => Boolean(auth);

const buildFcmMessage = (token, notification = {}) => ({
  message: {
    token,
    notification: {
      title: String(notification.title || "The Office on Rent").slice(0, 120),
      body: String(notification.body || "").slice(0, 300),
    },
    data: Object.fromEntries(
      Object.entries({ url: notification.url || "/", ...(notification.data || {}) })
        .map(([key, value]) => [key, String(value ?? "")]),
    ),
    android: {
      priority: "HIGH",
      ttl: "86400s",
      notification: { channel_id: "default", sound: "default" },
    },
  },
});

const sendFcm = async (token, notification) => {
  if (!auth) throw new Error("Android push is not configured on this server");
  const accessToken = (await auth.getAccessToken()).token;
  if (!accessToken) throw new Error("Could not authorize Android push delivery");
  return axios.post(
    `https://fcm.googleapis.com/v1/projects/${credentials.project_id}/messages:send`,
    buildFcmMessage(token, notification),
    { headers: { Authorization: `Bearer ${accessToken}` }, timeout: 15000 },
  );
};

module.exports = { isFcmConfigured, buildFcmMessage, sendFcm };
