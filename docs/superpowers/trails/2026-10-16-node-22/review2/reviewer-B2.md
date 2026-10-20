# Reviewer B2: the views, the layer and the signed-in path after the fixes

Head: `a3efaf2` on `abhay/node-22-hitl-ui`. Range: `9099b72..a3efaf2`, the F3 parts.

Proof legend:

- **Probe**: a scratch test outside the repo (`<scratchpad>/revb2/b2.test.ts`). I ran it with `npx vitest run --config <scratchpad>/revb2/vitest.config.mjs` from the worktree. It drives `reduceAgentUi`, the selectors and the view helpers.
- **Trace**: a line trace through the repo code or the installed library code.
- **Reading**: platform behavior that I did not run on a device.

Gates: `npm run typecheck` exits 0. `npx vitest run src/components/agent src/ui-guard.test.ts src/agent/client/boundary.test.ts` passes (9 files, 269 tests). I did not run Metro or the simulator.

## Verdict items that F3 owned

| Item | Status | Evidence |
|---|---|---|
| 2 (B1) | FIXED | `choicesOf` does not read the state and keeps every choice (`agent-ui-state.ts:308-322`). `canChoose` turns off only a choice that needs a mode call, and only while a call runs (`:324-331`). `choiceButtonsOf` disables a button and never removes it (`agent-ui-view.ts:320-322`). The closing card renders with `live` false: `pointerEvents="none"`, hidden from VoiceOver, every button disabled (`AgentAskSurface.tsx:90`, `:123`, `:141-151`). Probe: a recovered payment card during the mount read keeps the slots `[paid, not_paid, pay]`, and only `pay` is off. |
| 10 (B2) | FIXED, with a copy defect (finding 2) | `bannerOf` keeps the held ask during its own resume (`agent-ui-select.ts:115-124`). The banner is a sibling of the clip in the `box-none` root (`AgentBrowserLayer.tsx:99-119`), so it shows over the hidden or Watch frame. Probe: login ask, Take over, reply `user`, Resume. The layer is `hidden`. The banner holds `[resume, cannot, end]`, and `[cannot, end]` are on. |
| 12 (B12) | FIXED | In `take_over` and `paying` the clip spans the full window (`agent-ui-frame.ts:53-62`) with `pointerEvents: 'auto'` (`agent-ui-layer.ts:36`). Fabric returns the clip itself for a point that no child takes. So the status strip, the home strip and the gap below the banner stop at the clip. Test: `agent-ui-layer.test.ts:50-52`. |
| 14 (B4, B5) | PARTLY | In Watch the clip takes no touch, and VoiceOver cannot reach it (`agent-ui-frame.ts:52`, `agent-ui-layer.ts:36-39`). A transparent `Pressable` over the clip sends `free_take_over` (`AgentBrowserLayer.tsx:103-114`). The take-over root sets `accessibilityViewIsModal` (`agent-ui-layer.ts:34`). The 20 pt gutter serves only the old edge gesture. On iOS 26 and later the pad takes the full-screen back swipe and turns it into a take-over (finding 1). |
| 15 (B6) | FIXED | The pure `layerProps` sets `collapsable: false` on the root and the clip (`agent-ui-layer.ts:31-44`). A node test covers every frame (`agent-ui-layer.test.ts:29-32`). |
| 16 (B7) | FIXED | The layer takes `userId` as a prop (`AgentBrowserLayer.tsx:77`). The app passes it through `ChatBrowserLayer` (`:124-127`). The lab mounts the real layer (`AgentLab.tsx:310`). Residue: finding 4. |
| 17 (B8, C23 part) | FIXED in the app, NOT in the lab | `AgentUiForChat` is memoized on `agent`, `chatIds` (kept stable by `useSameList`), `activeChatId`, `openChat` (a stable ref callback) and `children` (`AgentUiProvider.tsx:52-105`). `AskSurfaceHost` is memoized and reads a `sameData` surface and the route (`:33-45`). `ChatScreen` reads two primitive selectors (`ChatScreen.tsx:139-141`). `StartCard` is memoized with a `sameData` selector (`StartCard.tsx:38-40`). Each selector is a module function or a `useCallback`, so `useAgentUiSelector` keeps one snapshot closure for each store. The lab passes a new `openChat` on each render (finding 4). |
| 19 (B11) | FIXED | `ChatScreen.tsx:141-144` closes the product sheet when `presentationOf` is not `hidden`. |
| 20 (B13, B14) | FIXED | `backToChat` checks `router.canGoBack()` and else replaces `/` (`agent-routes.ts:7-10`). The run screen and "Open chat" use it (`AgentUiProvider.tsx:37-43`). `startCardFor` turns an unavailable card with a decoded result into the decoded closed card (`agent-ui-view.ts:147-151`). Test: `agent-ui-view.test.ts:145`. |
| 23 (C11, view parts) | PARTLY | The `exact` branch is gone. `VERDICT_COPY` has no `exact` key (`agent-ui-copy.ts:64`), and the listing ask narrows its verdict (`agent-ui-state.ts:139`, `:165`). `familyOf` is deleted. `HANDOFF_COPY.approval` stays (`agent-ui-copy.ts:42-45`). `handoffCopy` (`agent-ui-view.ts:199-201`) and `handoffFamily` (`agent-ui-state.ts:123-126`) keep the `approval === undefined` fallback (finding 6). |
| 24 (C12, C13 part) | FIXED | `totalLimitOf` and `agentTargetOf` live in the model (`agent-ui-state.ts:428-436`). The Start facts (`agent-ui-view.ts:117-129`), the limit values (`:185-192`) and the payment flags (`agent-ui-select.ts:225`) use them. `closedLineOf`, `busyLineOf` and their maps moved to `agent-ui-view.ts:141-183`. `StartCard.tsx` holds no copy map. |

## Findings

### 1. [warning] On iOS 26 and later, a back swipe on the Watch area starts a free take-over

**Location**: `AgentBrowserLayer.tsx:103-114`, `agent-ui-layer.ts:4` and `:46-49`, `RunScreen.tsx:64-67`.

**Finding**: The Watch pad is a `Pressable` over the upper 55 % of the run screen, minus a 20 pt left strip. It lives in the layer, a sibling of the `Stack`, and not in the native stack screen. On iOS 26 and later, the native back gesture of the stack starts anywhere in the screen content, not only at the left edge. A touch that hits the pad never reaches that gesture. The pad gets the whole swipe. A `Pressable` calls `onPress` on release when the finger stays inside its bounds. So a back swipe in the upper half sends `free_take_over`: the agent pauses, and a full-screen page opens. A vertical drag on the page has the same result.

**Evidence** (Trace and Reading):

- `node_modules/expo-router/build/react-navigation/native-stack/types.d.ts:536-549` says that `fullScreenGestureEnabled` is "true by default" on iOS 26 and up. `NativeStackView.native.js:248` passes the undefined option as `fullScreenSwipeEnabled`.
- `node_modules/react-native-screens/ios/RNSScreen.mm:424-437`: `isFullScreenSwipeEffectivelyEnabled` returns YES for an undefined value on iOS 26. `RNSScreenStack.mm:326` uses the native `interactiveContentPopGestureRecognizer`.
- UIKit gives a touch only to the recognizers on the hit view and its ancestors. The pad is not a descendant of the navigation controller view.
- `node_modules/react-native/Libraries/Pressability/Pressability.js:483-515` keeps the press while the touch stays in the press region, and `:743-760` calls `onPress` on release. The pad sets no `onLongPress`.
- A disabled `Pressable` is still a hit target. So the pad also blocks the back swipe when `canTakeOver` is false.
- The device check ran on iOS 27 in the lab. The lab has no back stack, so it could not show this.

**Suggestion**: Delete the pad from the layer, and make the run screen spacer the touch target: `<Pressable style={spacer} onPress={takeOver} disabled={!view.canTakeOver} />`. In Watch the clip takes no touch and the root is `box-none`, so the touch reaches the spacer. The spacer is inside the stack screen, so the native back gesture sees the touch and can cancel the press. This deletes `watchPadOf`, `WATCH_GUTTER`, the pad block, the `runViewOf` call in the layer and two tests. It also removes the second VoiceOver "Take over" button. Check the swipe on a device after the change. The lab needs the same target under its top panel.

### 2. [warning] During the hand-back, the banner still says "You are in control" and "Pay on the page"

**Location**: `agent-ui-select.ts:115-124`, `agent-ui-view.ts:269-285`, `agent-ui-copy.ts:86-89`.

**Finding**: The item 10 fix shows the banner of the held ask while its own resume runs. At that moment the page is already hidden, because `presentationOf` drops the frame when a resume starts (`agent-ui-select.ts:66-69`). `bannerTextOf` does not know about the resume and shows the take-over lines. For up to `QUICK_CALL_BACKSTOP_MS` (15 s), the user reads "You are in control. The agent cannot see the page. Tap Resume when you finish." The Resume button is off, and no page shows. After "Give control back" on a payment, the banner says "You are in control. Pay on the page." and "Tap Pay on the page. Kyaloon never pays for you." No page shows, and "I paid" and "I did not pay" are live.

**Evidence** (Probe): login ask, Take over, reply `user`, Resume. `layerOf` gives `{ presentation: hidden, resuming: true }`. `bannerTextOf` gives the resolve line above. The payment banner uses the same `BANNER_LINES.payment` in both states.

**Suggestion**: Give the ask `Banner` a `handingBack` flag from `resumingAsk`. Let `bannerTextOf` show one fixed line, for example "The page goes back to the agent.", with the exits. Test the text in `agent-ui-view.test.ts`.

### 3. [nit] `LayerInput.resuming` and `LayerFrame.touches` are dead, and the frame holds one bit three times

**Location**: `agent-ui-frame.ts:4-11`, `:44`, `:47-62`, `agent-ui-layer.ts:34-39`, `agent-ui-layer.test.ts:68-71`.

**Finding**: `presentationOf` never returns `take_over` or `paying` while a resume runs (`agent-ui-select.ts:66-69`). So `touches = !layer.resuming` is always true in the two frames that read `resuming`, and it is false in the other frames. In each reachable frame, `touches`, `accessible` and `banner` have the same value. The test "while a resume runs, the page takes no touch" feeds `{ take_over, resuming: true }`. The selectors cannot produce that input, so the test guards nothing.

**Evidence** (Probe): the resume of a held ask gives `{ presentation: hidden, resuming: true }`.

**Suggestion**: Delete `resuming`, `LayerInput` and `layerOf`, and pass the `Presentation`. Give `LayerFrame` one `full` flag. `layerProps` then gets the clip touches, the accessibility props and the modal flag from that flag. Delete the unreachable test.

### 4. [nit] The lab defeats the ask surface memo, so the device check ran the old render path

**Location**: `AgentLab.tsx:265`, `:269`.

**Finding**: `openLabChat` is a new function on each lab render, and the lab renders again on each log line (`setLines` in `write`). `AskSurfaceHost` is memoized on `openChat`. So in the lab it renders again on each socket frame and each log line. Each render pushes new portal children through `updatePortal`, and the full sheet subtree renders again in the HeroUI `PortalHost`. The app no longer runs this path (item 17). The device check saw the sheet only in the lab.

**Suggestion**: Wrap `openLabChat` in `useCallback` with the dependency list `[write]`.

### 5. [nit] A second tap can answer the next ask, because the sheet does not close between two asks

**Location**: `AgentAskSurface.tsx:141-151`, `agent-ui-select.ts:94`.

**Finding**: When an answer leaves another ask in phase `asking`, the surface moves to that ask in the same store update. `isOpen` stays true. The new card renders in place, with its buttons in the same slots. A second tap on slot 0 answers the second ask.

**Evidence** (Probe): an `address` ask in chat A and an `outside_host` ask in chat B. Tap 1 on `approve` answers A with `approved`. The surface is B at once, with `[approve, decline, end]`. Tap 2 on slot 0 answers B with `approved` and `host_approved: "secure.payu.in"`. N22-D46 (one live task for each user) makes two open asks rare, so this is a nit.

**Suggestion**: Key `AskCard` by `ask.key`. Close the sheet for one frame between two asks, or ignore presses on a new card for its first 300 ms.

### 6. [nit] The approval fallback that the boundary rejects stays in the view

**Location**: `agent-ui-copy.ts:42-45`, `agent-ui-view.ts:199-201`, `agent-ui-state.ts:123-126`.

**Finding**: `HANDOFF_COPY` keeps an `approval` row. Two functions keep a branch for `kind: 'approval'` with no `approval` field. `checkHandoffInput` rejects that input at the client boundary, so no reachable input uses the row or the branches. Item 23 asked to delete them.

**Suggestion**: Give the handoff ask a narrowed input type, in which `kind: 'approval'` always has `approval`. Key `HANDOFF_COPY` by `Exclude<HandoffKind, 'approval'>`, and delete the two fallbacks.

## The open device defect: the first tap on a fresh ask sheet

**Result**: I cannot explain it from the code. The code rules out the model, the store, the client and the closing card. The cause is in the touch path, and I could not prove which part.

**What the evidence says** (Trace): a tap that reaches `choose` makes `answered` remove the ask at once. The surface becomes `none`, and the card renders inert. A second tap then answers nothing. The second tap did answer, and the Worker got one result (`worker-run2.log`, the `tool_result` at `1792158969390`). So the first tap never reached an accepted `choose`.

**Ruled out**:

1. The model. "I paid" needs no mode call, so `canChoose` keeps it on during the mount read (`agent-ui-state.ts:324-331`). Probe: during `{ call: 'read', owner: mount }`, the recovered card has `paid` on, and the tap gives one `answer` effect with `user_says_ordered`.
2. The store. `apply` drops an event only after dispose or for a stopped agent (`agent-ui-store.ts:74-76`). The second tap reached the same store.
3. The client. The ledger reconcile and the resent delivery for one call key run on one serial queue (`agentClient.ts:293-307`, `:582`, `:778`). No path aborts the ask at a relaunch. `endTask` runs only for a final status (`:395-405`), and the task was `at_payment`.
4. The closing card. After a relaunch `lastOpen` starts as null, so no inert card exists. When the surface is `ask`, the card is the current surface, and `live` is true (`AgentAskSurface.tsx:141-151`).
5. A stale surface. `sameData` keeps the old object only when the data is equal.

**Not ruled out**:

1. The first open of a fresh sheet moves for longer. On a fresh sheet the closed `BottomSheet.Content` is empty, because `card` is null. HeroUI calls `snapToIndex(0)` in an effect of the commit that first renders the card (`heroui-native/src/helpers/internal/components/bottom-sheet-content-container.tsx:144-160`). gorhom gets the card height only from the later JS `onLayout` (`@gorhom/bottom-sheet/src/components/bottomSheetView/BottomSheetView.tsx`, `handleLayout`). So the first snap aims at the detent of an empty sheet, and the detent change restarts the animation (`BottomSheet.tsx:1018`, `:1618`). Each later sheet starts from the height of the last card. This is the one code difference between a fresh sheet and a later sheet. I could not show that it drops a press, because a touch on a moving button still hits the button.
2. The lab renders the full sheet again on each log line (finding 4), and many lines arrive at a relaunch. A render does not remount the button, so I do not expect a lost press. The app does not run this path.
3. Outside the code: a click that only focuses the Simulator window gives the same Worker log.

**Next step**: In a Debug build, log `onPressIn` and `onPress` of each ask button, the gorhom `onAnimate` and `onChange`, and the result of `choose` (accepted or unchanged), each with a timestamp. Repeat the relaunch once. The log then separates "no touch reached the button", "a press-in with no press" and "the reducer refused the tap".

## The signed-in path: checked, no finding

- **Root layout**: `ChatBrowserLayer` and the `Stack` are inside `ChatAgentUi`, and `ChatAgentUi` is inside `ChatProvider`. Each screen and the layer read the same `AgentUiContext`. `RootLayout` renders again only on a theme change, so the `children` prop of the memoized `AgentUiForChat` stays the same.
- **HeroUI portal**: the sheet renders under `PortalHost` in `HeroUINativeProvider`, outside `AuthProvider`, `ChatProvider` and `AgentUiContext`. No portal child calls `useChatContext` or an agent UI hook. `AskCard` gets `dispatch` and `onOpenChat` as props. The HeroUI `Portal` provides the `BottomSheet` context again. Nothing throws.
- **Run route and deep link**: `app/task/[id]` redirects on a bad ID. With no history, Back and "Open chat" replace `/`. When the store arrives after the screen mounts, the new `dispatch` makes `useFocusEffect` send `route_focused` to the new store.
- **Start card in `ChatScreen`**: memoized with primitive props. The decoded result shows when the store is null or halted.
- **Composer lock**: two primitive selectors. An agent step does not render `ChatScreen` again.
- **Sign-out and account switch**: `bind()` stops the old agent, and the agent becomes null before a new user binds. The store becomes null. `AskSurfaceHost` unmounts the sheet, and the `lastOpen` state goes with it. The layer returns null, because `mountedDataStoreId` rejects the store of the old user. The cleanup in `AgentUiForChat` and the phase check in `apply` both dispose the old store. If a take-over leaves native mode `user` at sign-out, the mount read of the next user sees `user`, and `handedBack` sends a resume.
- **Lab port**: `labOrigin` and the Worker `portOf` accept only 1 to 65535. `labOrigin` falls back to 8787, and `portOf` exits. The lab is Debug only.
