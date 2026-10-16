# Reviewer B: the native layer and the React views

Head: `9099b72` on `abhay/node-22-hitl-ui`, base `5322b8e`.

Proof legend:

- **Test**: a failing or printing scratch test outside the repo (`<scratchpad>/revb/hazard.test.ts` and `stale.test.ts`, run with `npx vitest run --config <scratchpad>/revb/vitest.config.mjs` from the worktree). The test drives `reduceAgentUi` and the selectors.
- **Trace**: a line-by-line trace through the repo code or the installed library code.
- **Reading**: platform behavior that I did not check on a device.

Gates that I ran: `npm run typecheck` passes. `npx vitest run src/ui-guard.test.ts src/agent/client/boundary.test.ts src/components/agent src/agent/browser/agentBrowser.test.ts` passes (8 files, 191 tests).

## Findings

### 1. [critical] The ask sheet moves an exit answer under the user's finger, and the closing sheet stays live

**Location**: `src/components/agent/AgentAskSurface.tsx:122-127` (`choices.map`), `AgentAskSurface.tsx:135-149` (`AskSheet` and its `shown` ref), `src/components/agent/agent-ui-model.ts:308-323` (`choicesOf` drops a starred choice while `modeCall !== null`).

**Finding**: A tap on a starred choice ("Take over" or "I will pay") starts a mode call. `choicesOf` then removes that choice from the list. The sheet renders again, and the next button moves into slot 0: "I cannot do this" (resolve), "End task" (commit) or "Do not buy" (payment). After the reply, the surface becomes `none`, but `AskSheet` keeps the last card in `shown.current` and renders its buttons with live `onPress` handlers through the close animation.

**Evidence** (Test):

- Payment: choices `[pay, do_not_buy]`. After tap 1 the effects are `[take_over]` and the choices are `[do_not_buy]`. Tap 2 on slot 0 gives `{tool: 'stop_at_payment', outcome: 'abandoned'}`.
- Commit (`commit_method_selected`): `[take_over, end]` becomes `[end]`. Tap 2 gives `outcome: 'cancelled'`, and the task ends.
- After the takeOver reply (mode `user`), the held login ask still accepts `cannot`: a stale tap from the closing card gives `[resume, answer declined]`. The held commit ask still accepts `end`: `[resume, answer cancelled]`. `choicesOf` for phase `taken_over` keeps `cannot` and `end` (N22-D30), so the model cannot reject these taps.
- Layout (Trace): the gorhom sheet is bottom-anchored with dynamic sizing (`heroui-native/src/helpers/internal/components/bottom-sheet-content.tsx:269-300`). The content lays out top-down. When the top row goes away, the next row first renders at the old top-row position, and then the sheet animates down. The dismissed container gets `pointerEvents: 'none'` only when the close animation ends (`bottom-sheet-content.tsx:179-194`, `styles.dismissedContainer`).
- The worst case is a slow `takeOver` (main thread busy, backstop 15 s). The sheet then shows only "Do not buy" where "I will pay" was. A user who thinks the first tap did not register taps again and ends the purchase.

**Suggestion**: Keep every starred choice in the list and render it with `isDisabled` while a mode call runs. Add a `pending` flag next to `choices` in `Surface` and `Banner`, so no button moves. Render the closing card inert: when `surface.kind !== 'ask'`, render `shown.current` with no handlers, or drop the card at once. The ref write during render (`shown.current = surface`) is the mechanism that keeps the stale handlers alive, so remove it, or key it to the open state.

### 2. [warning] No control shows for a held ask while its resume runs

**Location**: `agent-ui-model.ts:707-714` (`presentationOf` drops the owned ask while `resuming`, row N22-R8), `agent-ui-model.ts:731-743` (`surfaceOf` shows only `asking` asks), `agent-ui-model.ts:750-755` (`bannerOf` returns null for `hidden` and `watch`), `AgentBrowserLayer.tsx:112-116` (the banner lives inside the layer frame).

**Finding**: Between "Resume" (login or commit) or "Give control back" (payment) and the native reply, no view renders a control for the held ask. The model still accepts `cannot`, `end`, `paid` and `not_paid`.

**Evidence** (Test): login ask, Take over, reply `user`, then choose `resume`. Result: presentation `hidden`, surface `none`, banner `null`, and `choicesOf` still returns `[cannot, end]`. N22-D30 says that a slow native call must never block an exit. Here the exits exist in the model, but no view shows them for up to `QUICK_CALL_BACKSTOP_MS` (15 s). After a `failed` reply the frame comes back with the notice, so the gap has a limit, but the user sees the chat with no way to end the task.

**Suggestion**: Move `TakeoverBanner` out of the layer. Render it after the layer, as the provider renders the ask surface. Let `bannerOf` keep the owned ask (with only the unstarred choices) while its own resume runs. The layer then has exactly one child, the view. This removes `bannerSlotStyle` and the `bg-background` class toggle from the layer, and the layer invariant becomes easier to read.

### 3. [warning] The keyboard of a take-over stays after the hand-back, and typed keys go to the hidden page

**Location**: `modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/AgentBrowserController.swift:77-79` (`resume()` only sets the mode). A grep for `resignFirstResponder`, `endEditing` and `keyboard` finds no hit in `modules/agent-browser/ios`, `src/components/agent` or `src/agent/browser`.

**Finding**: In a login, OTP, address or UPI ID take-over, the user types into a page field. A tap on a native banner button ("Resume", "I paid") does not resign the WKWebView content view. The hand-back then sets the hidden frame: opacity 0 and `pointerEvents: 'none'`. Neither change resigns the first responder.

**Evidence** (Trace and Reading): The keyboard stays up over the chat, and `KeyboardStickyView` (`ChatScreen.tsx:290`) lifts the locked composer above it. Each key goes into the invisible merchant field while the agent runs steps. A key press is not a touch, so `TouchPauseRecognizer` never pauses the agent. Device item 5 checks only focus from a hidden page, not this direction. RN `Keyboard.dismiss()` cannot fix it, because it blurs only an RN `TextInput`.

**Suggestion**: In Swift `resume()`, call `container?.endEditing(true)` before `mode.set(.agent)`. Add a device-check step: type in a page field, tap Resume, and check that the keyboard closes.

### 4. [warning] Watch takes the iOS back swipe, and it moves the page under the take-over finger

**Location**: `agent-ui-model.ts:921-922` (`frameOf` Watch), `AgentBrowserLayer.tsx:104-111`, `TouchPauseRecognizer.swift:10` (`cancelsTouchesInView = false`).

**Finding (a), the back swipe** (Trace): The layer is a later sibling of the `Stack`. In the Watch clip (from the top inset to about 57 % of the window height), the web view is the hit-test view. The native stack's edge-pan recognizer is attached inside the `Stack` subtree, so it never gets these touches. A left-edge back swipe that starts in the upper half lands on the page. The recognizer sets user mode, and the user gets a full-screen free take-over instead of the chat. The agent's running step is refused.

**Finding (b), the relayout** (Trace): The touch that enters user mode also reaches the page, because `cancelsTouchesInView` is false. One JS round trip later the frame changes: the clip `y` goes from `top` to 0, the view `y` goes from 0 to `top + bannerHeight`, and the view height goes from `H - top` to `H - top - banner - bottom`. So the page moves down by `bannerHeight` (`BANNER_ESTIMATE` 160 pt on the first take-over), and the viewport shrinks while the finger is down. The tap can click a page control or fail as a moved touch, and a scroll jumps. N22-D32 checks relayouts only against the agent's steps, not against the user's gesture.

**Suggestion**: In Watch, put a transparent RN `Pressable` over the clip inside the layer. It sends `free_take_over` (one native `takeOver()`), and the page keeps `touches: false` until the mode is `user`. Then the first touch has one meaning, and a left gutter (about 20 pt) of the clip can stay free for the back swipe.

### 5. [warning] VoiceOver: Watch skips the touch pause, and the take-over frame is not modal

**Location**: `agent-ui-model.ts:922` (`accessible: true` in Watch), `AgentBrowserLayer.tsx:104-110` (no `accessibilityViewIsModal`).

**Finding** (Reading, not checked on a device):

- In Watch, VoiceOver can reach the page. A VoiceOver double-tap on a web element runs WebKit's `accessibilityActivate` (a synthetic DOM press), not a `UITouch`. So `TouchPauseRecognizer` never fires, and the user and the agent act on the page at the same time. Safety invariant 15 assumes a touch.
- In `take_over` and `paying`, the wrapper is opaque but not modal for VoiceOver. VoiceOver still reads the chat or run screen below it (the composer, Start card buttons, "Back to chat"). The consent overlay sets `accessibilityViewIsModal`. The layer does not.

**Suggestion**: Set `accessible: false` in Watch. The run screen's "Take over" button is the accessible path. Set `accessibilityViewIsModal={frame.banner}` on the wrapper.

### 6. [warning] Invariant 13 depends on `overflow: 'hidden'` by accident

**Location**: `AgentBrowserLayer.tsx:18-20` (`layerStyle`). The lab uses the same function.

**Finding** (Trace): `node_modules/react-native/ReactCommon/react/renderer/components/view/ViewShadowNode.cpp:44-69` flattens a `View` unless it forms a stacking context or a view. In Watch the wrapper has opacity 1, `box-none`, `accessibilityElementsHidden` false, `importantForAccessibility` auto and no background. The only trait that keeps it a native view is `getClipsContentToBounds()`, from `overflow: 'hidden'`. In the hidden frame, opacity 0 and `pointerEvents: 'none'` keep it a view anyway.

**Evidence**: If a later edit removes `overflow: 'hidden'` (for a banner shadow, or to show a highlight box below the clip), every hidden to Watch change flattens or unflattens the wrapper. Fabric then reparents the `AgentBrowserView`: it removes the view from the window and inserts it again. That is the exact event that N22-D3 and N22-D33 forbid. No test covers `layerStyle`, because it is in a `.tsx` file that the node tests cannot load.

**Suggestion**: Put `collapsable={false}` on the wrapper. Move the prop set into a pure `layerProps(frame)` in a `.ts` file, and assert `collapsable: false` in a node test.

### 7. [warning] The device check tests a stand-in, not `AgentBrowserLayer`

**Location**: `src/agent/lab/AgentLab.tsx` (`LAB_LAYERS`, `NO_INSETS`, `frameOf(..., region, NO_INSETS, 0)`, `TakeoverBanner` in the lower panel). Spec call site 5: "It mounts no `AgentBrowserLayer`."

**Finding** (Trace): The lab view frame follows a manual "View frame" button, not `layerOf(state)`. It uses no insets, a banner height of 0, no accessibility props, no banner slot and no `bg-background`. So P2 steps 7 to 9 and device item 3 ("the page starts below the banner") cannot show the real behavior: the banner over the page, the relayout after a Watch touch (finding 4), touches off while resuming (N22-D23) and the frame drop on resume (finding 2). The one component that holds safety invariants 13, 15 and 18 does not run on a device before the merge. The coupling that blocks reuse is `useChatContext().agent?.userId` in `AgentBrowserLayer.tsx:89`.

**Suggestion**: Let `AgentBrowserLayer` read the user ID from the store (`deps.agent.userId`, exposed through `useAgentUiStore`). Then the lab can mount the real layer with the lab store. The same change removes the layer's per-token renders (finding 8).

### 8. [warning] Each streamed chat token renders the ask sheet again through the HeroUI portal

**Location**: `AgentUiProvider.tsx:13-26` (a new `<AskSurfaceHost />` element on each render), `AgentUiProvider.tsx:32-58` (`ChatAgentUi` reads the whole chat context), `AgentBrowserLayer.tsx:89`, `ChatScreen.tsx` (`useAgentUiState()` for a three-value lock), `node_modules/heroui-native/src/primitives/portal/portal.tsx` (`Portal` calls `updatePortal` in an effect on each new `children`).

**Finding** (Trace): `ChatProvider.tsx:116` replaces `chats` on each run event, and `reduceRunEvent` (`reduce-entry.ts:244-250`) returns a new `Map`. The chain is:

1. The context value changes, so `ChatAgentUi` renders.
2. `AgentUiProvider` renders and makes a new `<AskSurfaceHost />` element.
3. `AgentAskSurface` and `AskSheet` render, so `BottomSheet.Portal` gets new children.
4. `updatePortal` emits, and `PortalHost` renders the ask sheet subtree.
5. The gorhom sheet renders too, because `backgroundStyle` is a new array on each render (`bottom-sheet.tsx:248-251`).

This happens on each token, also with no ask open. `ProductSheet` already pays this cost, and node 22 doubles it. Also, `ChatScreen` (329 lines, `messages.map` with `ChatMarkdown`) subscribes to the whole store only to read `composerLockOf`. So each step and each mode event renders the chat list again, also while the chat sits under the run screen.

**Suggestion**: Make `ChatAgentUi` depend only on `agent`, the chat ID list and `activeChatId`. Create the surface host once (`React.memo`, or render it from a stable element). Add `useAgentUiSelector(select)` with primitive results for `ChatScreen` (the lock) and `StartCard`.

### 9. [warning] Store disposal depends on `bind()` stopping the old agent at once

**Location**: `AgentUiProvider.tsx:52-57`, `src/lib/chat/agent-binding.ts:41-48`, `agent-ui-store.ts:149-152` and `:173-180`.

**Finding** (Trace): The only dispose path is the `ChatAgentUi` cleanup with `agent?.phase() === 'stopped'`. That condition is true today only because `bind()` calls `void agent.stop()` before `setAgent`, and `stop()` sets `phase` before its first `await`.

**Evidence**: If a later path replaces the agent without a stop first, or makes the phase change async, the old store stays attached. Its `onModeChange` listener stays on the shared native module. Its normalization still emits a hand-back `resume` on a `user` event, because its last snapshot says `agent: 'running'` and it holds no take-over. It then takes the page back from the new user's take-over. Three files hold this rule by their call order, not by structure.

**Suggestion**: Let the store guard itself. In `apply`, or in the mode listener, check `deps.agent.phase() === 'stopped'` and dispose. A plain `useEffect(() => () => store?.dispose(), [store])` is not safe, because a StrictMode double effect would dispose a cached store.

### 10. [nit] ui-guard `styles: 0` hides the same inline styles that `ChatScreen` counts

**Location**: `src/ui-guard.test.ts:38-43`, `RunScreen.tsx:67-71`, `AgentAskSurface.tsx:182-185`, `AgentBrowserLayer.tsx:26-28` and `:109-113`.

**Finding** (Trace): `ChatScreen.tsx:188` and `HistoryDrawer.tsx:37` count `style={{ paddingTop: insets.top ... }}` in their budgets. `RunScreen` and `ConsentOverlay` build the same `{ paddingTop: insets.top, paddingBottom: insets.bottom }` object during render and pass it by name. Plan V5 step 1 asks for this so that the guard passes. So the guard number no longer counts inline styles. The frame styles of the layer are truly dynamic. The safe-area paddings are not special.

**Suggestion**: Count `style=` with an allow list (`layerStyle`, `viewStyle`), or use the Uniwind safe-area utilities (`pt-safe`, `pb-safe`) if the app feeds the insets to Uniwind.

### 11. [nit] Other HeroUI sheets sit above the take-over page

**Location**: `src/components/chat/ProductSheet.tsx:41-61`, `heroui-native/src/components/bottom-sheet/bottom-sheet.tsx:114-144` (`BottomSheet.Portal` wraps its content in `FullWindowOverlay`).

**Finding** (Trace): Each HeroUI sheet renders in a `FullWindowOverlay` above the root view, not in the app view tree. If a `ProductSheet` is open when a take-over starts, it covers the full-screen page and the banner, and its backdrop takes the first tap. The spec reasons about portal order only inside the app view tree (call site 1).

**Suggestion**: Close the product sheet when the presentation is not `hidden`.

### 12. [nit] `box-none` lets taps go through the opaque take-over wrapper

**Location**: `AgentBrowserLayer.tsx:105` and `:108`.

**Finding** (Trace): In `take_over` and `paying` the wrapper covers the window with `bg-background` but uses `box-none`. Fabric returns nil for the wrapper itself in that mode (`RCTViewComponentView.mm:839-841`). So taps in these areas go to the hidden screen below:

- the status bar strip
- the home indicator strip
- the gap below the banner when the stored `bannerHeight` (`BANNER_ESTIMATE`, or the previous banner) is taller than the new banner

**Suggestion**: Use `pointerEvents: 'auto'` when `frame.banner` is true. Keep `box-none` only for Watch.

### 13. [nit] "Open chat" calls `router.back()` without a back-stack check

**Location**: `AgentAskSurface.tsx:85-88`. Compare `RunScreen.tsx:47-50`.

**Finding**: `RunScreen` checks `router.canGoBack()`, but the sheet does not. A run route that a deep link opens (`kyaloon://task/<id>`) has no history, so the `GO_BACK` action is not handled.

### 14. [nit] The Start card ignores the decoded history result when the store is null or halted

**Location**: `StartCard.tsx:71`, and `startCardOf` (`agent-ui-model.ts`), which returns `unavailable` before it reads `decoded`.

**Finding**: With a proxied transport (`agent === null`) or a halted agent, each Start card in history shows "no agent" or "halted", also when `history-decode.ts` recorded `started` or `cancelled`. N22-D24 says that a reloaded card shows started or cancelled.

## Checked, no finding

- The layer never renders the view conditionally while the user ID holds. The key is the data store ID. The banner is a later sibling. No `zIndex` or `display` is used in the layer, the overlay or the surface. Uniwind's `View` wrapper (`uniwind/src/components/native/View.tsx`) has the same type for each `className`, so the `bg-background` toggle does not remount.
- Hit testing: with `overflow: 'hidden'`, Fabric's `betterHitTest` returns nil outside the clip (`RCTViewComponentView.mm:812-818`). In the hidden frame, opacity 0 and `pointerEvents: 'none'` block each touch.
- Today the dispose path runs on sign-out (finding 9 is a latent risk).
- The lab stays out of Release: `app/(dev)/agent-lab.tsx` requires it only under `__DEV__`. No production file imports `src/agent/lab/` or `src/agent/client/testing/`.
- Swift `takeOver()` is the same as `resume()`. `ModeState` uses a lock. A missing view gives `no_view` and changes no mode.
- The boundary test keeps its meaning. The UI imports only `index.ts` from the client, and `production.ts` stays a native entry that only `app/` imports.
