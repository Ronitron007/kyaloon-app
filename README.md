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
| EXPO_PUBLIC_API_URL | RealDose API base, ends with /api | https://api-staging-a14b.up.railway.app/api | https://api.kyaloon.com/api |
| EXPO_PUBLIC_WS_ORIGIN | Dev builds only: Origin header of the chat socket. Set `http://localhost` in the local `.env` for the staging API. | not set | not set |
| EXPO_PUBLIC_CHAT_PRECONNECT | 0 turns off the chat preconnect | not set | not set |
| EXPO_PUBLIC_CLAUDE_TRACE | 1 shows reasoning bubbles | optional | not set |

Local builds read `.env`. EAS builds read the EAS environment of the build profile (`development`, `preview`, or `production`).

Each `EXPO_PUBLIC_` value goes into the app bundle, so anyone can read it. Never put a secret in these values.

## Checks

- `npm run typecheck`
- `npm test`
- `npx expo install --check`

## How chat works

1. The user signs in with Apple or Google. Supabase (`jcwjehiiilfougysswis`) issues the session.
2. The app opens a WebSocket to `/api/chat/ws` on the RealDose API. The access token goes in the WebSocket subprotocol.
3. The API checks the token and forwards the socket to the kyaloonAI Worker.
4. A guest uses a `temp-` user id. After sign-in, the app moves the guest chats to the account.

## Troubleshooting

- vitest says "Cannot find native binding": delete `node_modules` and run `npm ci`. If the error stays, make `package-lock.json` again on macOS from an empty `node_modules`.
- The chat socket closes with "unauthenticated requests require temp- user_id": the session came from another Supabase project. Check `EXPO_PUBLIC_SUPABASE_URL`, then sign out and sign in again.
- The chat socket closes with "origin not allowed": RealDose did not accept the Origin header. iOS sends the API host as the Origin. RealDose accepts kyaloon.in, kyaloon.com, and localhost, but not the Railway staging host.
  - In a dev build, set `EXPO_PUBLIC_WS_ORIGIN=http://localhost`.
  - A preview build cannot set the Origin, so its chat fails on the staging API until RealDose accepts the Railway host.
- Google sign-in does not come back to the app: add `kyaloon://auth/callback` to the Supabase redirect URLs.
- Apple sign-in fails with an audience error: add `com.kyaloon.chat` to the client IDs of the Supabase Apple provider.
- The app does not start on iOS 27: check that `expo` is 58 or later, then run `npx expo prebuild --clean`.
