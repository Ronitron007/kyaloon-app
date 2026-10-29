# CLAUDE.md: Kyaloon iOS app

## What this repo is

- The Kyaloon iOS app: chat with the Kyaloon agent, and later the Kyaloon buying agent.
- Repo `Ronitron007/kyaloon-app`. It started on 2026-09-30 from `midl-journal` at `e539b46`. The old repo keeps the MIDL history.
- The build plan and the specs are in Notion: "Kyaloon Buying Agent — Build Plan".

## Fixed product rules

- iOS only (iPhone), India market.
- The agent browser is a WKWebView on the phone. Merchant cookies and sessions never leave the phone.
- The tool loop of the chat agent runs in the kyaloonAI ChatDO. It drives the phone browser through browser tools.
- Each browser tool call gets exactly one tool_result.
- The agent never places an order. The user always taps Pay.

## Stack

- Expo SDK 58 from the npm `next` tag, React Native 0.88 (release candidate), New Architecture, Hermes.
- The UIKit scene life cycle is on. SDK 58 has it built in.
- Minimum iOS 17.0 (`ios.deploymentTarget` in `app.json`).
- Expo Router in `app/`. Shared code in `src/` (import alias `@/`).
- Auth: Supabase project `jcwjehiiilfougysswis` (Apple and Google). Sessions stay in the Keychain (`src/lib/secure-store-adapter.ts`).
- Chat: a WebSocket to RealDose Fastify (`/api/chat/ws`). Fastify checks the token and forwards the socket to the kyaloonAI Worker.
- Direct chat (spec 1, off by default): when `EXPO_PUBLIC_CHAT_API_URL` is set, the chat socket goes to the kyaloonAI Worker (`/v1/chat/ws`). The token goes in the `Authorization` header. Chat HTTP stays on the RealDose API in phase 1. Spec: `docs/superpowers/specs/2026-10-03-direct-mobile-chat-connection-design.md`.
- Tests: vitest, node environment, files `src/**/*.test.ts`.
- UI kit (owner decision, 2026-10-02): HeroUI Native with Uniwind (Tailwind 4). Do not add a second component kit. Spec: `docs/superpowers/specs/2026-10-02-04c-component-library-v2.md`.
- Chat shell: a header, a history drawer on the right (`react-native-drawer-layout`), and one composer field with the send icon inside. The icons are SVG files in `src/components/icons/`. Spec: `docs/superpowers/specs/2026-10-04-chat-shell-drawer-composer.md`.
- Agent contracts (node 06): `src/agent/contracts/` is a byte-identical mirror of kyaloonAI `src/contracts/`. Never edit it. Import it through `src/agent/agent-contracts.ts`. To update it, run kyaloonAI `pnpm contracts:sync -- --source-ref <release sha> --app <this repo> --write`, then set the same SHA in `AGENT_CONTRACTS_RELEASE` in `.github/workflows/agent-contracts.yml`.

## Commands

- `npm run typecheck`: TypeScript, strict mode. It must pass before each commit.
- `npm test`: vitest. It must pass before each commit.
- `npx expo run:ios`: build and run on a simulator. Add `--device` for an iPhone.
- `npx expo prebuild --clean`: generate `ios/` again after a config change.
- `npx expo install <package>`: add an Expo or React Native package at the SDK 58 version.
- `npx expo install --check`: check the SDK 58 versions.
- `npm run lab:worker`: start the scripted Worker of the Debug-only agent lab on `ws://localhost:8787`. Set `LAB_PORT` to use another port, and open the lab with the same `port` query parameter, for example `LAB_PORT=8788 npm run lab:worker` and `kyaloon://agent-lab?ui=node22&port=8788`. The parameter `ui=node22` attaches the node 22 UI. Sign out, open the lab with `xcrun simctl openurl booted kyaloon://agent-lab`, then type `task`, `step`, `step-drop-ack` or `status` in the Worker terminal. The command `task` loads `https://example.com/`. The command `task <https url>` loads that page and puts its host in scope, for example `task https://blinkit.com/`. To show a control sheet, type `listing <verdict>`, `listing tall`, `handoff <kind>`, `approval <approval>`, `pay`, `pay flagged` or `pay tall` while the task runs. The `tall` seeds sit at the contract maximum, so the card must scroll. Type `pay` last, because the Worker issues only `stop_at_payment` at payment. In the node 22 panel, the Chat button makes a second lab chat active, so the return bar and the ask sheet show the task as in another chat.
- `npm run lint:comments:ts` and `npm run lint:comments:swift`: find code comments in the staged files. Add `--all` to check all tracked files. Add `--fix` to remove the comments.

## Simulator

- Use one simulator for every run: `kyaloon-verify` (iOS 26.2, UDID `51688648-F37E-4CF0-983D-B4271BBB4765`). Do not create a new simulator for a task, a spike, or a test.
- Never run `xcrun simctl create`. Never attach to another simulator unless the owner names it.
- Boot it only if it is shut down: `xcrun simctl boot kyaloon-verify`. Reuse a booted one.
- Build and install with `npx expo run:ios --device "kyaloon-verify"`. Start Metro with `npx expo start --dev-client`, then open the app on the same simulator. Without Metro, the dev client stays on its launcher screen.
- If `kyaloon-verify` is missing, stop and ask the owner. Do not make a replacement.
- Reason: a new simulator means a new boot, a new install, and a new sign-in each time. The simulator iOS version also matters. The iOS 18.4 and 18.5 runtimes lack `libswiftWebKit.dylib` (WebKit bug 293831), so 26.2 avoids that failure.

## Native code and config (CNG)

- Expo generates `ios/`. Git ignores it. Never edit a file in `ios/`.
- Change native settings only in `app.json` or in a config plugin. Then run prebuild with `--clean`.
- Some packages apply a config plugin when you install them (for example expo-location and expo-notifications). After each install, check the generated Info.plist and entitlements for new permissions and background modes.

## Code comments

- Never add a code comment in TypeScript, JavaScript or Swift. This rule applies to each person and each agent (owner decision, 2026-10-06).
- The pre-commit hook (`.husky/pre-commit`) runs the two comment linters in `scripts/comment-lint`. A staged file with a comment stops the commit.
- Never skip the hook with `git commit --no-verify`.
- If the hook stops a commit, run the `--fix` command that it shows. Then stage the files again.
- The linters skip `src/agent/contracts/` (the mirror) and `src/uniwind-types.d.ts` (Metro makes it again). They also skip third-party code, because its license header must stay: `src/agent/runtime/vendor/` (Playwright, Apache-2.0) and `tests/runtime/pages/vendor/` (React, MIT). They skip `RuntimeSource.generated.swift`, because the build script makes it again. They allow `/// <reference ... />` and `// swift-tools-version:`, because tools read these lines.
- `npm install` runs `husky` (the `prepare` script), which installs the hook. Each new worktree needs `npm install` before the hook runs.
- The removed comments are in `docs/comment-archive/2026-10-06-removed-comments.md` and `docs/comment-archive/2026-10-13-removed-comments.md`.

## TypeScript

- Strict mode. No implicit any. No `as any`, no `@ts-ignore`, no type shortcuts.
- Run the type check before you call a task done.

## Dependencies

- Never use `--legacy-peer-deps` or `--force`. Fix a version conflict at its root.
- Keep Expo packages at the SDK 58 versions. Do not upgrade one Expo package alone.
- `typescript` and `@types/react` follow the SDK 58 pins.
- Make `package-lock.json` again only on macOS, from an empty `node_modules`. The lockfile must keep the rolldown binding entries, or vitest cannot start.
- `npx expo install`, `npm install <package>` and `npm uninstall` can drop the rolldown binding entries (npm bug npm/cli#4828). After any of them, delete `node_modules` and `package-lock.json`, run `npm install`, and check that `grep -c '"node_modules/@rolldown/binding-' package-lock.json` prints 15.
- Keep `web-tree-sitter` and `@repomix/tree-sitter-wasms` at exact versions, and update them together. A newer `web-tree-sitter` can fail to load an older Swift grammar wasm.
- `package.json` has one temporary `overrides` entry: `"react-native": "$react-native"`. React Native 0.88.0-rc.3 is a pre-release, and without the entry `npm ci` fails on peer ranges. Remove the entry when Expo SDK 58 bundles React Native 0.88.0 final. Add no other override without the owner's approval.

## Env and secrets

- The app reads only 11 env names. `.env.example` lists them.
- Each `EXPO_PUBLIC_` value goes into the app bundle, so it is public. Never put a secret in the app env, in EAS, or in git.
- Use `src/lib/logger.ts` for app logging. Do not use `console` for new logs.
- Server keys never go into this repo: no Supabase service-role key, no database password, no model provider key, no log token.
- Never copy the `.env` file of the old `midl-journal` checkout. It holds server secrets and points at the old Supabase project.
- Never log an access token, a refresh token, an Apple identity token, or an OAuth code.
- Local builds read `.env`. EAS builds read the EAS environment that the build profile names.

## Debugging

- Fix the most obvious cause first. Be direct. Do not add broad diagnostic logs.
- The chat socket closes with code 1008: read the close reason.
  - "authentication required": the socket has no valid token. The app refreshes the token once, then shows sign-in.
  - "origin not allowed": the API host is not on kyaloon.in or kyaloon.com. React Native sends the API host as the Origin. For staging, use `https://api.kyaloon.in/api`, not the Railway host.
- Direct chat closes with 4401: the token expired. The app refreshes it once and reconnects. A second 4401 shows sign-in.
- Direct chat closes with 4403: the chat belongs to another account. The app shows that the chat is not available.
- Direct chat closes with 1008 or 1009: the app sent a frame that the Worker does not accept. Check the message limits in spec 1 section 10.
- "Invalid JWT" or an audience error at sign-in: check the Supabase project and the Apple client ids first.

## Code changes

- When you rename a type, a route, or a schema, update every consumer before you commit. Search the whole repo first.
- Confirm the scope before you start: exploration, or a full build. Do not build a full feature unless the task says so.
- Treat all data from the owner as important, unless the owner says otherwise.
- React Native only (owner, 2026-10-02). Do not port web (React DOM) code into the app, and do not run web code in a web view. From RealDose web, copy only values, such as colors and API routes.

## Git

- Branch names start with `rohan/`. One branch per task. Never commit to `main`.
- Commit, push, and open a PR with `gh pr create`. The owner reviews and merges.
- Before each push, scan the diff for secrets.

## Writing

- Write docs and PR text in ASD-STE100 Simplified Technical English: active voice, one idea per sentence, short sentences.
