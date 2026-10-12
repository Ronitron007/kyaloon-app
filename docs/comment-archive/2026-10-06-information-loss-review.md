# Information loss from the comment removal, 2026-10-06

Three review agents read the removal diff. This file lists the removed comments that held a fact the code does not show now. Each line gives the code place, the lost fact, and a fix that needs no comment: a name, a helper, a constant, or a test. Nobody applied these fixes. The full text of each comment is in `2026-10-06-removed-comments.md`.

Line numbers are approximate. They point at the code after the removal.

## Safety and order rules (fix first)

- `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/PolicyGate.swift:21` `checkoutSegments`: a direct load of a Blinkit `/checkout` URL started a payment and locked the cart (probe, 2026-10-05). Fix: rename to `neverLoadByUrlCheckoutSegments`.
- `AgentBrowserLogic/PolicyGate.swift:27` `isCartAdd`: a load of the Amazon cart-add URL adds the item again, so native code never repeats it. Fix: rename to `isNonIdempotentCartAdd`.
- `AgentBrowserLogic/Recovery.swift:14,18` `TabRecovery.mayReload`: never reload a checkout or payment page (owner decision, 2026-10-05). The page on screen can differ from the target after `history.pushState`. Fix: extract `isOrderSensitive(_ url:)`.
- `AgentBrowserLogic/NavigationRule.swift:4`: a form resubmission sends the form again, and the form can be an order or a payment. Fix: extract `blocksFormResubmission`.
- `AgentBrowserWebKit/WebKitPageDriver.swift:13,91,106`: the driver keeps the method of each main-frame load, so it never reloads a POST page. Fix: rename `lastCommittedGet` to `reloadableGetPage`, and extract `reloadLastGetPageIfAllowed`.
- `AgentBrowserLogic/StepRunner.swift:166` `.processTerminated` gives `.outcomeUnknown`, because the request can have reached the server. Fix: a named helper.
- `AgentBrowserLogic/Deadline.swift:9`: never use `Task.sleep` for a deadline (10 s became about 42 s in the background). Never call `wait` on the main thread. Fix: rename to `blockingWaitOffMainThread`.
- `AgentBrowserWebKit/WebKitPageDriver.swift:124`: WebKit sends no `didFinish` for a back navigation to a `pushState` entry, so the wait also ends when the web view shows the target URL. A main-thread call fails at once. Fix: extract `watchForSettledUrl` and `failsOnMainThread`.
- `modules/agent-browser/ios/AgentBrowserModule.swift:3` and `AgentBrowserController.swift:10`: the step runner blocks on a background queue while WebKit works on the main thread. After `reloaded: false` the tab stays as it is. Fix: rename `work` to `blockingStepRunnerQueue`, and `processListener` to `processTerminatedListener`.
- `modules/agent-browser/index.ts` and `src/agent/browser/dataStore.ts:1`: `dataStoreId` is a random UUID from SecureStore and never the auth user ID (privacy rule). Fix: a branded type `DataStoreId`, and a test that the ID never equals the user ID.
- `src/agent/browser/agentBrowser.ts:29` `BACKSTOP_EXTRA_MS = 70_000`: Swift is the only clock. The client stops at the deadline plus 60 s (bot-check wait) plus 10 s. Fix: `BOT_CHECK_WAIT_MS + BACKSTOP_MARGIN_MS`.
- `src/lib/chat/auth-coordinator.ts:45-59`: one forced refresh at a time, and callers share its result, so they do not rotate the same refresh token. Do not refresh a short-lived new token in a loop. `expiresAt` is in Unix seconds. Fix: `singleFlightRefresh`, `expiresAtSeconds`.
- `src/lib/chat/device-store.ts:32` `clearAccountDeviceState`: add each new per-account key here, or the key survives sign-out. Fix: an `ACCOUNT_DEVICE_KEYS` array and a test.
- `src/lib/chat/device-store.ts` legacy profile: older builds kept health data on the phone. The app removes it at each start. Fix: rename to `purgeLegacyHealthProfileAtStart`.
- `src/lib/chat/stream/DirectChatSession.ts:52` `log`: log structured events only, never a token, a header or a frame body. Fix: a `SafeLogFields` type.
- `src/lib/chat/transport-config.ts:14`: an invalid URL makes chat unavailable and never selects the legacy route. Only a development build can use http. Fix: a test, and rename `isDev` to `allowCleartextHttp`.

## Sync rules with other repos

- `src/lib/chat/agent-steps.ts:19` `PROXY_TOOL_LABELS` must match `WORKER_PROXY_DATA_TOOLS` in RealDose `api/src/chat/workerProxy.ts`. Fix: a sync test.
- `src/lib/chat/history-decode.ts:24` `RENDER_TOOL_MAP` must match the Worker tool surface. `show_user_profile_form` is absent on purpose (ADR 2026-04-14, decision 4). Fix: a test.
- `src/lib/chat/stream/worker-frames.ts:42`: the turn frame has no `category`, because the Worker adds it. Fix: a test.
- `src/lib/chat/stream/direct-frames.ts:136`: the client checks the server frame limits, because the server closes with 1008 on a bad frame. Fix: rename to `mirrorServerFrameLimits`.
- `modules/agent-browser/ios/Core/Sources/logic-checks/MirrorFixtureChecks.swift:13` `decoded >= 23`: release 3 has 7 native request fixtures and 16 action fixtures. Fix: two named constants.

## Stream and cursor rules

- `src/lib/chat/stream/ChatSession.ts:53` `resumeCursor`: only `block_end`, `tool_use` and a matching `turn_end` move it. Deltas do not. Fix: rename to `highestConfirmedSeq`.
- `src/lib/chat/reduce-entry.ts:64` `appendAssistantBlock`: the order of bubble selection stops a later block from erasing an earlier one. Fix: extract `bubbleToFinalize` and add tests.
- `src/lib/chat/stream/events.ts:1`: each turn ends with exactly one `done` or `error` event. Fix: a `TerminalEvent` type and a test.
- `src/lib/chat/stream/DirectChatSession.ts:83,122,600,641`: the `Connection` object is the generation guard. Rebuild and replay wait for `resume_complete`. Turn limits count foreground time only. Fix: `isCurrent(conn)`, `GuardedConnection`, `pauseLimitsWhileBackground`.
- `src/components/chat/ChatProvider.tsx:222,309,428` and `chat-failure.ts`: reload history before a send, so a new turn does not resume from an old cursor. A retry sends the same turn ID, so the server removes the duplicate. Fix: rename to `reloadEntryToRefreshResumeCursor` and `retryLastTurnWithSameTurnId`.

## Empty catch blocks

- About 20 empty `catch {}` and `onerror = () => {}` blocks in `ChatSession.ts`, `DirectChatSession.ts`, `ChatProvider.tsx` and `secure-store-adapter.ts` lost their reason, for example "onclose starts the recovery". Fix: named helpers such as `closeSocketQuietly`, `ignoreStorageFailure` and `ignoreSocketErrorOnCloseDecides`.

## UI rules

- `src/components/chat/ChatScreen.tsx:148`: `KeyboardController.dismiss()` blurs the enriched field, and `Keyboard.dismiss()` does not (04b R11). Fix: rename to `blurEnrichedFieldAndDismissKeyboard`.
- `src/components/chat/ChatHeader.tsx:21`: the title layer comes first in the tree, so the buttons on top get the taps. Fix: a component name.
- `src/components/chat/ProductSheet.tsx:9` `SCORE_INK`: keep full class names, so Tailwind finds them. Never build these strings. Fix: rename to `SCORE_INK_LITERAL_CLASSES`.
- `src/components/chat/UserMessageText.tsx:20`: the package gives attributes without the `data-` prefix. Fix: a local name.
- `src/ui-guard.test.ts:17,42`: the reason for each allowed style block, and `BottomSheetTextInput` crashes because gesture-handler 3 has no `TextInput`. Fix: an `expect` message string.
- `src/lib/secure-store-adapter.ts:5` `CHUNK = 1800`: Keychain items hold about 2 KB, and Supabase sessions are larger. Fix: rename to `KEYCHAIN_ITEM_CHUNK_CHARS`.

## Commands that were only in comments

- `swift run logic-checks` in `modules/agent-browser/ios/Core`, and `--write-golden` to write the golden replies again.
- `xcrun simctl openurl kyaloon-agent-browser kyaloon://browser-lab` opens the developer screen.
- `AgentBrowserLogic` builds on macOS with the command line tools. `AgentBrowserWebKit` and its tests need Xcode and an iOS simulator.

Fix: add these to the Commands section of `CLAUDE.md` or to `package.json` scripts.

## From the merge of main, 2026-10-13

The merge of `main` (PRs #17 and #22) removed 109 more comments. Their text is in `2026-10-13-removed-comments.md`. Nobody read all 109 for lost facts. This section lists the facts found so far.

- `modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/WebKitRuntime.swift:62,83,101`: the runtime calls the Objective-C forms `__callAsyncJavaScript` and `__evaluateJavaScript` on purpose. In a build for iOS 17, the Swift forms link `libswiftWebKit.dylib`, and the iOS 18.5 simulator does not have that library. The `webkit` CI job failed for this reason at `cf7ada1`, and `9a493bd` changed the calls. Do not change them back to the Swift forms. Fix: rename `evaluate` to `evaluateWithoutSwiftWebKitOverlay`. The `webkit` CI job on the iOS 18.5 simulator also fails when the Swift forms come back.
