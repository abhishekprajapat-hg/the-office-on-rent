# Office On Rent — mobile app (v2)

From-zero rebuild (Oct 2026) of the Expo / React Native app. Same backend, same store
identity (`com.theofficeonrent.crm`, EAS project `cc83e8b0…`) as the previous
app, which it replaced. Progress and the module
plan live in [ROADMAP.md](ROADMAP.md).

## Run

```bash
npm install
npm start            # dev client (needs a dev build on the phone)
npm run start:go     # Expo Go
npm run web          # browser preview
```

The app talks to `https://crm.theofficeonrent.com/api` unless `EXPO_PUBLIC_API_BASE_URL`
is set (see `.env.example`).

The Field ops map uses Google Maps on Android, which needs a key baked into the
build: set `GOOGLE_MAPS_ANDROID_API_KEY` as an EAS secret (or in the shell for a
local build); `app.config.js` passes it on. Without it the screen draws its own
map. iOS uses Apple Maps and needs no key.

Version 2.1.0 added native modules (`expo-print`, `expo-sharing`,
`react-native-maps`), so it needs a new build; with `runtimeVersion` set to the
app version, 2.1.0 updates never reach 2.0.0 installs.

## Push notifications

The server sends chat, task and approval alerts to Android through Firebase
Cloud Messaging (FCM). The phone registers a native FCM token directly with
the CRM backend. Android delivery does not depend on Expo account credentials.
Settings → "This phone" shows registration status and errors.

The Firebase project is `the-office-on-rent`, with Android package
`com.theofficeonrent.crm`. Its public `google-services.json` is next to
`app.config.js` and is picked up automatically for local builds. EAS builds
can use `GOOGLE_SERVICES_JSON` as a file environment variable.

The backend needs a service account with the Firebase Cloud Messaging API
Admin role. Set `FCM_SERVICE_ACCOUNT_FILE` to the absolute path of its private
JSON key on the server. Keep that key out of Git and limit file access to the
backend process user. Rebuild and install the app after the config and backend
key are in place, then use Settings → "Send a test notification" on a phone.
Expo Go cannot receive remote push notifications on Android.

iOS continues to use Expo push and needs its APNs credentials configured by
the owner of the Expo project.
While the app is open, messages also show as an in-app banner over the
socket connection, whether or not push is set up.

## Check

```bash
npm run typecheck
npm test             # pure logic in src/lib (node:test, no device needed)
```

## Layout

```
src/api         one file per backend module; types.ts holds the shapes
src/auth        session restore, sign in / out
src/theme       tokens (colours, type, spacing) + light/dark provider
src/ui          the component kit every screen is built from
src/components  shared rows and fields (LeadRow, TaskRow, DateTimeField)
src/lib         pure logic — statuses, formatting, attendance maths (tested)
src/navigation  bottom tabs, stack, deep links
src/screens     one folder per module
```
