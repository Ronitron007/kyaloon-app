# Kyaloon (iOS)

Kyaloon is an iPhone app for chat with the Kyaloon agent. It is also the base for the Kyaloon buying agent.

The app uses Expo SDK 58 (npm `next` tag), React Native 0.88, and the New Architecture. It runs on iPhone only, on iOS 17.0 or later.

## Requirements

- macOS with Xcode 27 and the iOS 27 simulator runtime (Xcode > Settings > Components).
- Node.js 22.13 or later, and npm 11.
- EAS CLI (`npm install -g eas-cli`), signed in to the account that owns `@oofwhite/kyaloon`.
- For a device build: an iPhone in Apple team `CPZSPGH2U2`, with Developer Mode on.

## Setup

1. Clone the repo.
2. Copy `.env.example` to `.env`. Do not copy an `.env` from another checkout.
3. In `.env`, set `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the publishable key (`sb_publishable_...`) of Supabase project `jcwjehiiilfougysswis`.
4. Run `npm ci`.

## Run

- Simulator: `npx expo run:ios`
- iPhone: `npx expo run:ios --device`
- JS only, when a development build is already on the device: `npm start`
- Cloud development build: `eas build --profile development --platform ios`

Expo generates `ios/` (Continuous Native Generation). Do not edit it. After a change to `app.json` or a config plugin, run `npx expo prebuild --clean`.

## Environment

| Name | Use | Development and preview | Production |
|---|---|---|---|
| EXPO_PUBLIC_SUPABASE_URL | Supabase auth | https://jcwjehiiilfougysswis.supabase.co | same |
| EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Supabase auth | publishable key (sb_publishable_...) | same |
| EXPO_PUBLIC_API_URL | RealDose API base, ends with /api | https://api.kyaloon.in/api | https://api.kyaloon.com/api |
| EXPO_PUBLIC_CHAT_API_URL | Direct chat socket: HTTPS origin of the kyaloonAI Worker, with no path. Chat HTTP stays on the RealDose API in phase 1. | not set | not set |
| EXPO_PUBLIC_WS_ORIGIN | Dev builds only: Origin header of the chat socket, for an API on localhost or a LAN address. | not set | not set |
| EXPO_PUBLIC_CHAT_PRECONNECT | 0 turns off the chat preconnect | not set | not set |
| EXPO_PUBLIC_CLAUDE_TRACE | 1 shows reasoning bubbles | optional | not set |
| EXPO_PUBLIC_SENTRY_DSN | Sentry DSN for errors and crashes | not set | set in EAS when ready |
| EXPO_PUBLIC_POSTHOG_KEY | PostHog project API key | not set | set in EAS when ready |
| EXPO_PUBLIC_POSTHOG_HOST | PostHog ingest host | default `https://us.i.posthog.com` in code | `https://eu.i.posthog.com` for EU Cloud |
| EXPO_PUBLIC_APP_ENV | Sentry environment tag and analytics context | `development` in dev when unset | `production` or your EAS profile name |

Local builds read `.env`. EAS builds read the EAS environment of the build profile (`development`, `preview`, or `production`).

Each `EXPO_PUBLIC_` value goes into the app bundle, so anyone can read it. Never put a secret in these values.

## Monitoring and analytics

When `EXPO_PUBLIC_SENTRY_DSN` is set, the app sends JavaScript errors and unhandled crashes to Sentry. It sends the Supabase user id only (no email or name). When the DSN is empty, Sentry stays off and error reporting is a no-op.

When `EXPO_PUBLIC_POSTHOG_KEY` is set, the app sends manual screen views, lifecycle events, and events you add later. It identifies users with the Supabase user id only. When the key is empty, analytics is a no-op.

Get a Sentry DSN from a free-tier Sentry project for React Native. Get a PostHog key from a free-tier PostHog Cloud project (Project settings > Project API key). Set the host to `https://us.i.posthog.com` or `https://eu.i.posthog.com`.

Set values in EAS with plaintext visibility, for example:

```bash
eas env:create --environment production --name EXPO_PUBLIC_SENTRY_DSN --value "https://..." --visibility plaintext
eas env:create --environment production --name EXPO_PUBLIC_POSTHOG_KEY --value "phc_..." --visibility plaintext
```

Readable stack traces in Sentry need a follow-up native build config (not in this repo yet): add `["@sentry/react-native/expo", { "organization": "<org>", "project": "<project>" }]` to `app.json` plugins, wrap Metro with `getSentryExpoConfig` from `@sentry/react-native/metro` (keep the existing Uniwind wrapper), set `SENTRY_AUTH_TOKEN` as an EAS secret, run `npx expo prebuild --clean`, and ship a new dev client build.

## Checks

- `npm run typecheck`
- `npm test`
- `npx expo install --check`

## How chat works

1. The user signs in with Apple or Google. Supabase (`jcwjehiiilfougysswis`) issues the session.
2. The app opens a WebSocket to `/api/chat/ws` on the RealDose API. The access token goes in the WebSocket subprotocol.
3. The API checks the token and forwards the socket to the kyaloonAI Worker.
4. Chat needs a session. With no session, the app shows the sign-in screen and opens no socket.
5. Direct chat (spec 1, off by default): when `EXPO_PUBLIC_CHAT_API_URL` is set, the app opens only the chat socket on the kyaloonAI Worker (`/v1/chat/ws`). The access token goes in the `Authorization` header, not in the subprotocol. In phase 1 the chat history calls stay on the RealDose API.

## Troubleshooting

- vitest says "Cannot find native binding": delete `node_modules` and run `npm ci`. If the error stays, make `package-lock.json` again on macOS from an empty `node_modules`.
- The chat socket closes with "authentication required": the socket has no valid token. The app refreshes the token once, then shows sign-in. If a new sign-in does not help, check `EXPO_PUBLIC_SUPABASE_URL`. A token from another Supabase project is not valid.
- The chat socket closes with "origin not allowed": RealDose did not accept the Origin header. React Native sends the API host as the Origin, and RealDose accepts only kyaloon.in, kyaloon.com, and localhost.
  - Use an API host on kyaloon.in or kyaloon.com. Do not use the Railway host `api-staging-a14b.up.railway.app`.
  - For an API on localhost or a LAN address, set `EXPO_PUBLIC_WS_ORIGIN=http://localhost` in a dev build.
- Direct chat closes with 4401: the token expired. The app refreshes it once and reconnects. A second 4401 shows sign-in.
- Direct chat closes with 4403: the chat belongs to another account. The app shows that the chat is not available.
- Direct chat closes with 1008 or 1009: the app sent a frame that the Worker does not accept. Check the message limits in spec 1 section 10.
- Google sign-in does not come back to the app: add `kyaloon://auth/callback` to the Supabase redirect URLs.
- Apple sign-in fails with an audience error: add `com.kyaloon.chat` to the client IDs of the Supabase Apple provider.
- The app does not start on iOS 27: check that `expo` is 58 or later, then run `npx expo prebuild --clean`.
