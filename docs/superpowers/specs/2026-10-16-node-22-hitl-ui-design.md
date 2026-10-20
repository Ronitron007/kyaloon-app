# Node 22 · Human-in-the-loop UI (alpha subset): design

**Date:** 2026-10-16
**Status:** design for implementation. The base is arena candidate 1 ("one pure model"), with the grafts G1 to G10 of the synthesis.
**Branch:** `abhay/node-22-hitl-ui`, cut from `origin/main` at `5322b8e`.
**Inputs:** the context document `docs/superpowers/specs/2026-10-16-node-22-hitl-ui-context.md`, the arena synthesis `.audit/arena/synthesis.md`, the judge report `.audit/arena/judge.md`, the brief `.audit/arena/brief.md`, and the node 08 consent excerpt `.audit/node-08-consent-excerpt.md`.
**Plan:** `docs/superpowers/plans/2026-10-16-node-22-hitl-ui.md`.

Citation rules. A plain path is in the app worktree at `5322b8e`. A path that starts with `kyaloonAI:` is in the Worker worktree `kyaloonAI/.worktrees/abhay/node-22-read` at `b50f110`. `C:N` is line N of `src/agent/contracts/agent-contracts.ts` (release 4). "Context N" is a section of the context document. This document checks each code fact against the two worktrees. Where an arena file and the code disagree, this document follows the code.

## Status and scope

**Goal (Notion).** The user watches, takes over, approves and pays with native screens. Every approval is a native control, never a web control or model text (D35).

**In scope (alpha).**

1. The run route with Watch and take-over, and the step feed. A feed line shows a tick only when every action result is `ok` (Notion #15).
2. The Start card: product, pack, store, quantity and caps. Start and Cancel answer the open Start through `AgentControls.start` and `cancelStart`.
3. The review card from `stop_at_payment`: lines, fees, discount, coupon, total, address label, slot and the flags that the phone computes. "I will pay" switches to user mode and the full-screen frame.
4. The login and OTP handoff sheet, the take-over and Resume.
5. The UPI fallback text.
6. The consent screen with the node 08 buying agent notice 1.0, before the first task.
7. A minimal native answer for every other control request that the alpha Worker can send. No request waits 30 minutes for a UI that does not exist.

**Out of scope.**

- Mini mode, the profile screen and the delivery-pin screen.
- Settings: limits, connected stores, consent withdrawal, licenses and the Live Activity.
- Tool cards with "Buy with agent", and the sign-out prompt.
- The Stop button (node 10).
- The order confirmation card and order capture (node 23).
- Background mode (node 24).

**Stays out.** No code comments. No edit of `src/agent/contracts/`. No contract release. No new package. No edit of `ios/`.

## Decisions

The rows N22-D1 to N22-D15 restate the fixed decisions D1 to D15 of the brief. The rows N22-D16 to N22-D25 are the grafts G1 to G10. The rows from N22-D26 are rules of the base, the parent corrections, and the changes that this document makes after a check against the code.

| ID | Decision | Reason | Source |
|---|---|---|---|
| N22-D1 | Node 22 owns only the UI. It uses `AgentControls` and `AgentUiPort` from `src/agent/client/index.ts` as they are. | The node 21 client owns every frame and every result. This design needs no client change. | Brief D1 |
| N22-D2 | Consent is a phone-only gate. The app holds notice 1.0 as typed `NoticeBlock[]` data with its SHA-256. It stores the grant on the phone per signed-in user. A tap on Start without a grant opens the notice. Only "I agree" continues to `start()`. "Not now" returns to the Start card. | The port stays attached, so the Worker can offer the buying tools. `start()` does the first page load, so no browser tool runs before the grant (08-R3). The notice shows only at a tap (08-R12). | Brief D2 |
| N22-D3 | One `AgentBrowserView` for the whole app. No second view with the same data store. No teleport package and no TrueSheet. | A second view takes the web view and leaves `no_view` when it unmounts (context 1.1, point 3). | Brief D3 |
| N22-D4 | `confirm_listing` with verdict `exact` answers `auto_accepted` with no UI. Every other request gets a native card or sheet with fixed copy per kind, from tables keyed by the contract enums. | The client asks the port for every verdict (`agentClient.ts:164-168`). A missing kind must fail the build. | Brief D4 |
| N22-D5 | The UI never answers `approved` for kind `approval` with approval `commit_method_selected`. That card offers Take over, then Resume (answer `declined`), and End task (`cancelled`). | The selected method can place the order with no UPI step. Review focus 2 of the build plan. | Brief D5 |
| N22-D6 | The Expo module and the controller gain one native call `takeOver()`. It sets the mode to `user` and returns the mode envelope, like `resume()`. A touch on the page in Watch also enters user mode. | No JS call enters user mode today (context 3.8). | Brief D6 |
| N22-D7 | Before a `request_handoff` answer `resolved`, the UI calls `resume()` and checks the reply. On `no_view` or any reply other than mode `agent`, it does not answer `resolved`. | The client observes the page after `resolved`. A page in user mode is withheld (`StepRunner.swift:432`). | Brief D7 |
| N22-D8 | The alpha never answers `confirmation_seen`. After "I will pay", the banner shows the UPI fallback text and "I paid" (`user_says_ordered`) and "I did not pay" (`user_says_not_ordered`). The review card offers "Do not buy" (`abandoned`). No highlight of Pay. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md` (CC-R27): the banner is gone. The dock label shows the UPI fallback and "I paid". The control panel shows "I paid", "I did not pay" and "Give control back". | Order capture is node 23. The contract gives no ref for the Pay control. | Brief D8 |
| N22-D9 | The UPI fallback text is "If no UPI app opens, choose the QR code or UPI ID option on the page." It shows on every payment take-over, in the dock label, or in the panel while it is open. | No signal reports a missing UPI app. Node 12 blocks `upi:` links (`NavigationRule.swift:4-7`). | Brief D9; changed by `2026-10-18-control-circle-design.md` |
| N22-D10 | The Start settings are `DEFAULT_TASK_SETTINGS` with `max_total_inr` clamped to `spec.caps.max_total_inr`. The target is the first target with `policyMode === 'agent'`. | The Worker refuses settings above the cap (`kyaloonAI:src/buying/start-grant.ts:102`). `checkTaskSpec` refuses any target that is not in agent mode (C:1267), so the rule picks `targets[0]` in practice. | Brief D10, code check |
| N22-D11 | The run route is `app/task/[id].tsx`. The `id` is the chat ID. The run route is bare behind the page, with an end view after the task. | Every `AgentControls` method takes the chat ID. | Brief D11; changed by `2026-10-18-control-circle-design.md` |
| N22-D12 | While the chat task is `created`, `running`, `needs_user`, `at_payment` or `user_paying`, the composer is off. The placeholder names the reason. | The chat run waits on the task. A message in that window has no defined outcome in the alpha (node 21 Q-b). | Brief D12 |
| N22-D13 | Tests run in vitest node on `.ts` files. No render harness and no new test package. UI logic lives in plain `.ts` modules. New UI files join `MIGRATED` in `src/ui-guard.test.ts`. | No React testing library is installed (context 6, constraint 21). | Brief D13 |
| N22-D14 | A Debug-only lab path shows every sheet and card on the simulator with the real components. The lab Worker gains commands for `confirm_listing`, `request_handoff` and `stop_at_payment`. | The node test cannot show a sheet. | Brief D14 |
| N22-D15 | No code comments. No edit of `src/agent/contracts/`. Strict TypeScript with no casts that lie. HeroUI Native only, theme classes, no hex colors. No edit of `ios/`. The release 5 mirror is a separate change. | Repo rules. | Brief D15 |
| N22-D16 | The port rejects its promise when the client aborts the ask. The client then returns `ABORTED` and sends nothing. The store never rejects for any other reason. | `askControl` awaits the port (`agentClient.ts:493`). A promise that never settles keeps the `asks` entry and blocks the serial queue of that call key (`agentClient.ts:293-307`). A rejection without an abort sends `cancelled` (`agentClient.ts:495`). | G1, judge C1-2; changed by N22-R31 |
| N22-D17 | Mode `unknown` counts as `agent` for the free Take over guard. The store reads the mode when the view mounts, not at boot. | Before a view attaches, `getMode()` returns `no_view` (`AgentBrowserModule.swift:49-53`). Swift sends `onModeChange` only on a change (`Ports.swift:22-29`). | G2, judge C1-1 |
| N22-D18 | D7 is a type. `AnswerRule<'resolved'>` must carry `before: 'resume_required'`. The reducer reads every choice of every family from one typed `ANSWER_TABLE`. | A `resolved` rule without a resume does not compile. | G3 |
| N22-D19 | When the mode is `user` at a Start, the model puts `resume` before `start`. | In user mode, `loadUrl` loads nothing and replies `user_control` with a withheld page (`StepRunner.swift:119-121`). | G4; changed by N22-R29 |
| N22-D20 | The payment take-over offers "Give control back". It resumes and returns to the review card with no answer. | A wrong "I will pay" tap must not end the task. | G5 |
| N22-D21 | A Release build cannot open the notice or start while an owner value stays null (`noticeReady`). A Debug build shows a visible marker in place of the value. The tests stay green. | The notice must not ship with a placeholder (08 excerpt, section 4.1). | G6 |
| N22-D22 | A recovered `stop_at_payment` shows "I paid" and "I did not pay" first, then "I will pay". | An app kill during the UPI switch is the common case. | G7 |
| N22-D23 | `frameOf` turns page touches off while a `resume` call is in flight. | It narrows the race where a touch lands between the resume reply and the observe. | G8 |
| N22-D24 | `history-decode.ts` reads the Start result of each Start card. A reloaded card shows started or cancelled. | History drops the card today (`history-decode.ts:176-211`). | G9 |
| N22-D25 | When the ask chat is not the chat on screen, the sheet shows "Another chat needs you." and an "Open chat" button. The sheet keeps "Open chat". The return bar opens a live task in any chat with `openRun`. | The answer goes to the right call anyway. The line tells the user which chat asks. | G10; changed by `2026-10-18-control-circle-design.md` |
| N22-D26 | One pure transition function `reduceAgentUi` holds every rule. A view sends a `UiAction`. The model decides. The store runs the effects. | One owner for each rule. The rules test in node. | Base |
| N22-D27 | `HANDOFF_FAMILY`, `APPROVAL_FAMILY`, `STATUS_RULES` and every copy table use mapped types over the contract enums. | A new contract kind or status fails the build until a table names it. | Base |
| N22-D28 | One field `modeCall` owns "a native mode call is in flight". At most one call runs. Each call carries a sequence number. A reply with another sequence number changes nothing. | The native work queue is concurrent (`AgentBrowserModule.swift:4`). Two calls can interleave (judge C3-1). The sequence number keeps a late reply from settling the next call. | Base, this document |
| N22-D29 | When the last holder of user mode ends, the model puts `resume` before every other effect of that event (the hand-back). A failed hand-back sets the mode to `unknown`, so the rule does not loop. | "I paid", "I cannot do this", "End task", an abort and a final task all return the view to the agent before the next step. | Base; changed by N22-R27, N22-R28 |
| N22-D30 | "End task", "I cannot do this", Decline and the payment answers have no `modeCall` guard. | A slow native call must never block an exit (judge C2-3, C3-2). | Base |
| N22-D31 | Each native mode call races `QUICK_CALL_BACKSTOP_MS` (15 s). A timeout or a rejection counts as `failed`. | Every native call in the codebase has a backstop (`agentBrowser.ts:56-77`). | Base |
| N22-D32 | The page view has one rect, `pageRectOf`, in every presentation. | A step never meets a relayout while the agent can act. | Base; changed by `2026-10-18-control-circle-design.md` |
| N22-D33 | The layer root renders after the `Stack`, with the clip and the dock as static children. It never unmounts while a user stays signed in. No `display: 'none'`, no `zIndex` change. Hidden is the named constant `HIDDEN_PLACEMENT`. | A `zIndex` change on Fabric reorders the native subviews. An unmount strands the web view. | Base, synthesis; changed by `2026-10-18-control-circle-design.md` |
| N22-D34 | The ask surface shows one ask at a time, in arrival order. The sheet has no dismiss path. Changed on 2026-10-20 by `2026-10-20-page-switch-design.md`: "See the page" minimises it into the dock and the return bar, and it never answers. A tucked held ask keeps the queue (PS-R17). | An approval must stay on screen until a button answers it (judge C2-2). | Base |
| N22-D35 | The consent notice is an overlay, not an Expo Router route. | A route adds a second owner of "the notice is open" and dismiss paths to map. | Base |
| N22-D36 | `agentUiFor` keeps one store per agent object in a `WeakMap`. A provider remount gets the same store and the same port. | The client asks once (`agentClient.ts:485-503`). A new port never sees an old ask. | Base |
| N22-D37 | Effects of one batch run in order, and the runner awaits each one. Batches run side by side. | `[save_consent, start]` stores the grant before the first page load. A 30 s Start never blocks an answer. | Base |
| N22-D38 | `user_ms` is `round(at - askedAt)`, clamped to 0 to 86,400,000. | A value outside the range fails every rung of the ladder (`results.ts:164-172`). The client then halts. | Base |
| N22-D39 | `familyOf` maps kind `approval` with no `approval` field to the `commit` family. | The contract parse makes this case impossible (C:3121-3131). If it happens, the family with no Approve button wins. | Base; changed by N22-R38 |
| N22-D40 | The step feed comes from `lastStep(chatId)`. A new task ID resets it. It keeps the newest 50 lines. A relaunch empties it. | The client keeps only the newest step (context 2). | Base |
| N22-D41 | The review card flags come from the phone: total above the settings limit, unit price above the cap, quantity not the task quantity, total not equal to the lines. All amounts use paise. The cart-total gap flag is out. | No `AgentControls` method exposes page signals (context 7.3, gap 1). | Base; changed by N22-R39 |
| N22-D42 | The Start card reads `task(chatId)`. It joins the card to the task by `pending.tool_use_id`. | The tool input is `{}` (C:3097). The card can arrive before its snapshot. | Base, constraint 12 |
| N22-D43 | `ChatProvider.tsx` does not change. `AgentBrowserHost` moves from `production.ts` into `AgentBrowserLayer.tsx`. `app/_layout.tsx` still imports `createProductionAgent`. | The boundary test keeps its known edge (`boundary.test.ts:76`). | Base |
| N22-D44 | `AgentLab` gets a "Node 22 UI" switch. With the switch on, it attaches a node 22 store in place of `labUiPort`. `labUiPort`, `LAB_ANSWERS` and `autoStart` stay. | `lab-driver.test.ts` uses them. The node 21 lab run must still work. | Base, synthesis reject |
| N22-D45 | The model `reason` shows only as secondary text under "The agent says:". It never forms a title or a button. | Native cards use fixed copy and verified facts (C:3133). | Base |
| N22-D46 | Assumption: one live task per user. Two chats never drive two tasks on one view at the same time. | The Worker reserves the task at the Start grant through the UserDO (`kyaloonAI:src/buying/start-grant.ts:122`, `kyaloonAI:src/durable-objects/user.ts:107-110`). | Parent correction |
| N22-D47 | `support@kyaloon.com` stays in the notice. The privacy policy URL is an owner value behind the `noticeReady` gate, like `PROVIDER_RETENTION`. | The email is in the node 08 text. The URL is in no source (node 08 Q17). | Parent correction |
| N22-D48 | The store keeps one map of waiters keyed by `AskKey`. A type guard `isAnswerFor(tool, answer)` narrows each answer. | A per-tool mapped table cannot take a write through a deferred index type without a cast. | This document |
| N22-D49 | `history-decode.ts` gets a dedicated `start_purchase_task` branch. The tool does not join `RENDER_TOOL_MAP`. | `renderToolToChatMessage` builds content without `tool_use_id` (`history-decode.ts:47-61`). The card would lose its join key. | This document, code check |
| N22-D50 | `ConsentStore` lives in `consent-notice.ts`. It reuses `KeyStore` and the user ID check of `userDataStoreKey` from `src/agent/browser/dataStore.ts`. | One SecureStore pattern. Owner K writes it before owner S needs it. | This document |
| N22-D51 | `composerLockOf` returns `start_open`, `shopping` or null. Each lock has its own placeholder. | A user with an open Start must answer the card, not wait. | This document |
| N22-D52 | The free Take over button needs an empty ask surface. Changed on 2026-10-20 by `2026-10-20-page-switch-design.md` (PS-R7): a minimised ask counts, so it turns the free take-over off. | An open sheet covers the run screen. A free take-over under a sheet leaves two owners of the page. | This document |
| N22-D53 | One seed file `src/agent/client/testing/control-seeds.ts` holds a valid input for every handoff kind, approval kind, verdict and payment case. The lab Worker and the tests import it. | One source. The file has no node-only import, so the lab bundle can load it. | This document |
| N22-D54 | `fake-native.ts` gets a persistent mode per process. `touch(n)` keeps its one-shot meaning. A new `touchPage(process)` sets the persistent mode. In user mode, a step refuses every action, `observe` returns the withheld page, and `loadUrl` fails like Swift. | Node 21 tests use `touch(n)` as a one-shot. Node 22 tests need the real user-mode rules (context 7.2, gap 7). | This document, code check; changed by N22-R40 |
| N22-D55 | `chats_known` carries the active chat ID too. | G10 needs the chat on screen. | This document |
| N22-D56 | A chore handoff (login, otp, captcha, location) returns the page by itself. The model owns `ChoreWatch`, the store feeds the device-only `readChore` and a clock, and the return reuses `choose(key, 'resume')`. Invariant 11 changes to "no page content". | Owner direction of 2026-10-16: the user must not hand control back each time. | `2026-10-17-hand-back-design.md` |
| N22-D57 | One dock above the page hosts every page control: the control circle, the label beside it and the control panel. The take-over banner is gone (CC-D2). | Owner direction of 2026-10-18: the controls overlapped the page. | `2026-10-18-control-circle-design.md` |
| N22-D58 | The circle can be dragged. On release it snaps to the nearer side edge, inside a band that keeps it off the store header, the store bar and the keyboard (CC-D6). | A fixed circle covers the same spot of every login or payment page. | `2026-10-18-control-circle-design.md` |
| N22-D59 | An ask in the `asking` phase gets answers only on its sheet. A held ask or a hold gets answers only in the dock. Dock buttons carry only a `HeldChoice` (CC-D5). | "I will pay" stays on the review card. | `2026-10-18-control-circle-design.md` |
| N22-D60 | The pure model owns the open panel (`DockState.panel`). A tap on the page while the panel is open only closes the panel (CC-D4). A page tap within 300 ms of a page tap that closed the panel does nothing (CC-R17). | A tap meant to close the panel must not pause the agent. | `2026-10-18-control-circle-design.md` |
| N22-D61 | A pinned return bar above the chat composer opens the page of a live task with `openRun`, in any chat (CC-D7). | Owner direction of 2026-10-18: after Back to chat no control led back to the page. | `2026-10-18-control-circle-design.md` |

## Usage (caller's view)

### README for `src/components/agent/`

The node 22 UI is one model, one store and thin views.

- `agent-ui-model.ts` is pure. It holds the state, the events, the effects, the transition function `reduceAgentUi`, the answer table, and every selector that a view reads.
- `agent-ui-copy.ts` holds every fixed string, keyed by the contract enums and the model unions.
- `agent-ui-store.ts` is the shell. `createAgentUiStore(deps)` attaches the one `AgentUiPort`. It feeds client snapshots and native mode events into the model, and it runs the effects. `agentUiFor(deps)` returns one store per agent object.
- `consent-notice.ts` holds notice 1.0 as data, its hash, the owner values, the `noticeReady` gate and the grant store.
- `AgentUiProvider.tsx` gives the store to React. `ChatAgentUi` builds the production store from `useChatContext().agent`.
- The views (`AgentBrowserLayer`, `AgentAskSurface`, `StartCard`, `RunScreen`) read the state with `useAgentUiState()`, derive what they show with a selector, and send user actions with `useAgentUiDispatch()`.

A view never calls `AgentControls`, never calls the native module, and never answers a request. A view sends a `UiAction`. The model decides. The store acts.

### Call site 1: the root layout (`app/_layout.tsx`)

```tsx
<ChatProvider>
  <StatusBar style="dark" />
  <ChatAgentUi>
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: background } }} />
    <AgentBrowserLayer />
  </ChatAgentUi>
</ChatProvider>
```

`ChatAgentUi` makes one store per agent and attaches the port. `AgentBrowserLayer` replaces `AgentBrowserHost`. It renders after the `Stack`, so it sits above the navigator in sibling order. `AgentUiProvider` renders `AgentAskSurface` after its children, so the consent overlay sits above the layer. The HeroUI portal host is the last child of `HeroUINativeProvider`, so a HeroUI sheet draws above all of them. The file keeps one `style={{` (`src/ui-guard.test.ts:18`).

### Call site 2: the chat screen (`src/components/chat/ChatScreen.tsx`)

```tsx
case 'start_purchase_task':
  return activeChatId === null ? null : <StartCard chatId={activeChatId} toolUseId={content.tool_use_id} decoded={content.result ?? null} />
```

```tsx
const agentUi = useAgentUiState()
const lock = agentUi === null || activeChatId === null ? null : composerLockOf(agentUi, activeChatId)
const composerDisabled = !isInitialized || loading || activeEntry.isStreaming || activeEntry.chatEnded || Boolean(activeEntry.pendingToolUseId) || lock !== null
const placeholder = activeEntry.chatEnded ? 'This chat has ended' : lock === null ? 'Ask anything' : COMPOSER_LOCK_COPY[lock]
```

`ChatTool` reads `activeChatId` from `useChatContext()`. The file keeps two `style={{` (`src/ui-guard.test.ts:21`).

### Call site 3: a view (`src/components/agent/StartCard.tsx`)

```tsx
export function StartCard({ chatId, toolUseId, decoded }: StartCardProps): ReactElement {
  const state = useAgentUiState()
  const dispatch = useAgentUiDispatch()
  const card = useMemo(() => (state === null ? UNAVAILABLE_CARD : startCardOf(state, chatId, toolUseId, decoded)), [state, chatId, toolUseId, decoded])
  if (card.kind !== 'open') return <StartCardClosed card={card} chatId={chatId} />
  return (
    <Card>
      <StartFacts task={card.task} request={card.request} />
      <Button isDisabled={!card.canStart} onPress={() => dispatch({ type: 'start_tapped', chatId, toolUseId })}>
        <Button.Label>{START_CARD_COPY.start}</Button.Label>
      </Button>
      <Button variant="secondary" isDisabled={!card.canCancel} onPress={() => dispatch({ type: 'cancel_tapped', chatId, toolUseId })}>
        <Button.Label>{START_CARD_COPY.cancel}</Button.Label>
      </Button>
    </Card>
  )
}
```

The view does not know about consent. The model opens the notice when the grant is absent (N22-D2).

### Call site 4: the run route (`app/task/[id].tsx`)

```tsx
export default function TaskRoute(): ReactElement {
  const { id } = useLocalSearchParams<{ id: string }>()
  if (typeof id !== 'string' || id.length === 0) return <Redirect href="/" />
  return <RunScreen chatId={id} />
}
```

`RunScreen` sends `route_focused` and `route_blurred` from `useFocusEffect`. The model derives Watch from the focused chat and its task status.

### Call site 5: the lab (`src/agent/lab/AgentLab.tsx`)

The lab makes its client inside a `useEffect` and keeps it in `clientRef` (`AgentLab.tsx:105-171`). With the switch on, the same effect makes the store in place of `client.attachUi(labUiPort(write))`:

```tsx
const store = createAgentUiStore({
  agent: client,
  native: AgentBrowserModule,
  consent: consentStoreOf(SecureStore),
  debug: true,
  now: Date.now,
  openRun: (chatId) => write(`openRun ${chatId}`),
  log: (event, fields) => write(`${event} ${JSON.stringify(fields)}`),
})
store.setChats([LAB_CHAT_ID], LAB_CHAT_ID)
store.dispatch({ type: 'route_focused', chatId: LAB_CHAT_ID })
setStore(store)
return () => store.dispose()
```

```tsx
<AgentUiProvider store={store}>
  <LabView frame={labFrame} dataStoreId={viewStore} onMounted={() => store?.viewMounted()} />
  <TakeoverBanner />
  {openStartId === null ? null : <StartCard chatId={LAB_CHAT_ID} toolUseId={openStartId} decoded={null} />}
  <StepFeed chatId={LAB_CHAT_ID} />
</AgentUiProvider>
```

The lab URL `kyaloon://agent-lab?ui=node22` turns the switch on at mount. So a relaunch keeps the node 22 store, and `labUiPort` never answers a recovered ask. The lab keeps its own visible view (context 1.1, point 5). It mounts no `AgentBrowserLayer`. The root `ChatAgentUi` has a null store while the lab runs, because the lab refuses to run while a production agent exists (`src/agent/browser/lab.ts:10-14`). A "View frame" button cycles the lab view through full, Watch and hidden, with the styles that `frameOf` gives. The device check uses it for the opacity 0 question.

### Call site 6: a node test (`src/components/agent/agent-ui-store.test.ts`)

```ts
const rig = track(createRig())
const process = rig.process({ ui: false })
const store = createAgentUiStore({
  agent: process.client,
  native: rig.native.modeFor(process.id),
  consent: memoryConsent(true),
  debug: true,
  now: rig.now,
  openRun: () => undefined,
  log: () => undefined,
})
const link = await process.connect()
if (link === null) throw new Error('the store attached no port')
await rig.serverStart(process, link)
const id = rig.issue('request_handoff', HANDOFF_SEEDS.login)
await rig.heal()
const key = askKey(RIG_CHAT, id)
store.dispatch({ type: 'choose', key, choice: 'take_over' })
await rig.heal()
store.dispatch({ type: 'choose', key, choice: 'resume' })
await rig.heal()
expect(rigPayload(rig.results(id)[0]?.text ?? '')).toMatchObject({ outcome: 'resolved' })
expect(rig.worker.dispositions(id)).toEqual(['accepted'])
```

The store must exist before `connect()`. Without a port, `hello()` returns null (`agentClient.ts:865-870`), and the rig `connect()` returns null (`client-rig.ts:279`).

## Shape

### Module map

New files:

| Path | Kind | Owns |
|---|---|---|
| `src/components/agent/agent-ui-model.ts` | pure `.ts` | State, events, effects, `reduceAgentUi`, `ANSWER_TABLE`, the family tables, every selector, `frameOf`, `HIDDEN_PLACEMENT`, `startRequestOf`, `paymentFlagsOf`. |
| `src/components/agent/agent-ui-copy.ts` | pure `.ts` | Every fixed string, keyed by the contract enums and the model unions. |
| `src/components/agent/agent-ui-store.ts` | plain `.ts` shell | The port, the waiters, the effect runner, the subscriptions, `agentUiFor`, `isAnswerFor`. |
| `src/components/agent/consent-notice.ts` | pure `.ts` | Notice 1.0 as `NoticeBlock[]`, its SHA-256, the owner values, `noticeReady`, the grant record, `ConsentStore`, `consentStoreOf`. |
| `src/components/agent/AgentUiProvider.tsx` | React glue | The context, `ChatAgentUi`, `useAgentUiState`, `useAgentUiDispatch`, `useAgentUiStore`. |
| `src/components/agent/AgentBrowserLayer.tsx` | view | The one `AgentBrowserView`, the data store load, its frame, `TakeoverBanner`, `layerStyle`, `viewStyle`. |
| `src/components/agent/AgentAskSurface.tsx` | view | The consent overlay and the one ask sheet with `ListingCard`, `HandoffCard` and `ReviewCard`. |
| `src/components/agent/StartCard.tsx` | view | The Start card. |
| `src/components/agent/RunScreen.tsx` | view | The run screen: Watch spacer, status, `StepFeed`, Take over, Back to chat. |
| `app/task/[id].tsx` | route | Renders `RunScreen` with the chat ID (N22-D11). |
| `src/agent/client/testing/control-seeds.ts` | test kit | A valid input for each handoff kind, approval kind, verdict and payment case. |
| `src/components/agent/agent-ui-model.test.ts` | test | Transitions, properties, tables against the contract. |
| `src/components/agent/agent-ui-copy.test.ts` | test | Copy totality and the fixed texts. |
| `src/components/agent/agent-ui-store.test.ts` | test | The shell against the node 21 rig. |
| `src/components/agent/consent-notice.test.ts` | test | The hash, the notice text, the gate, the grant store. |

Changed files:

| Path | Change |
|---|---|
| `modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/AgentBrowserController.swift` | One method `takeOver()`, next to `resume()`. |
| `modules/agent-browser/ios/AgentBrowserModule.swift` | One `AsyncFunction("takeOver")`, next to `resume`. |
| `modules/agent-browser/ios/Core/Tests/AgentBrowserWebKitTests/AgentBrowserWebKitTests.swift` | One test for `takeOver()`. |
| `modules/agent-browser/index.ts` | `AgentBrowserNativeModule` extends `AgentBrowserModeNative`. |
| `src/agent/browser/agentBrowser.ts` | `AgentBrowserModeNative`, `ModeReply`, `readModeReply`, `modeReplyOf`. |
| `src/agent/browser/agentBrowser.test.ts` | Tests of the mode reply parse and the backstop. |
| `src/agent/client/testing/log.ts` | `NativeOp` gains `takeOver` and `resume`. |
| `src/agent/client/testing/fake-native.ts` | The persistent mode per process, `modeFor`, `touchPage`, `failModeNext`, `mode`. |
| `src/agent/client/testing/kit.test.ts` | Tests of the fake mode and the seeds. |
| `src/agent/client/testing/lab-worker.ts` | Commands `listing`, `handoff`, `approval` and `pay` with arguments. |
| `src/agent/client/testing/lab-worker.test.ts` | One case per new command. |
| `src/agent/client/production.ts` | Delete `AgentBrowserHost` and its imports. Keep `createProductionAgent`. |
| `src/agent/lab/AgentLab.tsx` | The "Node 22 UI" switch and the "View frame" button. |
| `app/_layout.tsx` | `ChatAgentUi` around the `Stack` and `AgentBrowserLayer`. |
| `src/lib/chat-types.ts` | `StartPurchaseTaskContent` joins `ToolUseContent`. |
| `src/lib/chat/history-decode.ts` | The Start branch and the Start result map (N22-D24, N22-D49). |
| `src/lib/chat/history-decode.test.ts` | Tests of the Start decode. |
| `src/components/chat/ChatScreen.tsx` | One `ChatTool` case and the composer lock. |
| `src/ui-guard.test.ts` | The new `.tsx` files and the route join `MIGRATED`. |
| `CLAUDE.md` | The lab line under "Commands" names the new lab Worker commands. |

`ChatProvider.tsx`, `src/agent/client/*` other than `production.ts`, and `src/lib/chat/reduce-entry.ts` do not change. The live Start render already builds `{ tool_type: 'start_purchase_task', tool_use_id }` (`reduce-entry.ts:90-93`).

### The data structure first

The model has one state value. `reduceAgentUi` is the only writer of every field. The table names the events that change each field and the readers.

| Field | Changed by | Read by |
|---|---|---|
| `agent` | `snapshot` | Every selector, normalization. |
| `mode` | `mode_changed`, `mode_replied` | `presentationOf`, `runViewOf`, normalization, the free rows. |
| `modeCall`, `modeSeq` | `choose`, `free_take_over`, `free_resume`, `view_mounted`, `start_tapped`, `consent_agreed`, normalization (each starts a call), `mode_replied` (clears it). | `choicesOf`, `presentationOf`, `layerOf`, `bannerOf`, `runViewOf`. |
| `freeTakeOver`, `freeNotice` | `mode_changed`, `mode_replied`, `ask_opened`, every answer row. | `presentationOf`, `bannerOf`, normalization. |
| `asks` | `ask_opened`, `ask_aborted`, `choose`, `mode_replied`, `mode_changed`. | `surfaceOf`, `bannerOf`, `presentationOf`, `runViewOf`, `chatsToRead`. |
| `knownChats`, `activeChat` | `chats_known` | `chatsToRead`, `liveChat`, `surfaceOf`. |
| `chats` | `snapshot` | `startCardOf`, `runViewOf`, `composerLockOf`, `presentationOf`, `surfaceOf`. |
| `route` | `route_focused`, `route_blurred` | `presentationOf`, `surfaceOf`, `chatsToRead`. |
| `consent.grant`, `consent.openFor` | `consent_loaded`, `start_tapped`, `consent_agreed`, `consent_declined`, `cancel_tapped`, `snapshot` | `surfaceOf`, `startCardOf`. |
| `consent.noticeReady` | `initialState` only | The Start rows. |
| `starts` | `start_tapped`, `consent_agreed`, `cancel_tapped`, `start_settled`, `cancel_settled` | `startCardOf`. |

The store holds two things outside the state. The waiters are functions, so the state stays plain data. The listeners are React subscriptions. The model refers to an ask only by its `AskKey`.

Dominant access patterns:

1. A request arrives. `askPort` calls `port.answer(request, signal)`. The store adds a waiter and applies `ask_opened`. The model appends one `OpenAsk`. `surfaceOf` returns it. `AgentAskSurface` renders the card. One lookup by key and one append.
2. The user taps a button. The view sends `choose { key, choice }`. The model reads the rule from `ANSWER_TABLE`, checks the choice against `choicesOf`, and returns an `answer` effect or a mode effect. The store settles the waiters of that key. The client builds the frame.
3. The client notifies. The store reads `phase()`, `task(chatId)` and `lastStep(chatId)` for each chat in `chatsToRead(state)` and applies `snapshot`. One map write per chat.
4. A frame. `AgentBrowserLayer` calls `frameOf(presentationOf(state), screen, insets, bannerHeight)` (N22-R59). Pure arithmetic.

The ask list is short. The Worker allows one open device call per task (`fake-worker.ts:926` mirrors the rule), and one user has one live task (N22-D46). A linear scan is enough.

### Type sketch: `agent-ui-model.ts`

In every sketch, a function body is `throw new Error('not implemented')`. The rules follow in the tables after the sketch.

```ts
import {
  DEFAULT_TASK_SETTINGS,
  toPaise,
  type ActionStatus,
  type ApprovalKind,
  type ConfirmListingInput,
  type ConfirmListingResult,
  type HandoffKind,
  type NativeMode,
  type RequestHandoffInput,
  type RequestHandoffResult,
  type StartPurchaseTaskResult,
  type StopAtPaymentInput,
  type StopAtPaymentResult,
  type TaskState,
  type TaskStatus,
} from '../../agent/agent-contracts'
import type { ModeReply } from '../../agent/browser/agentBrowser'
import type { AgentPhase, CancelStartOutcome, ControlAnswer, ControlRequest, StartOutcome, StartRequest, StepView } from '../../agent/client'

export type AskKey = `ask:${string}:${string}`
export type StartKey = `start:${string}:${string}`

export function askKey(chatId: string, toolUseId: string): AskKey {
  throw new Error('not implemented')
}

export function startKey(chatId: string, toolUseId: string): StartKey {
  throw new Error('not implemented')
}

export type ListingVerdict = ConfirmListingInput['verdict']
export type DecodedStart = StartPurchaseTaskResult['status']

export const HANDOFF_FAMILY = {
  login: 'resolve',
  otp: 'resolve',
  captcha: 'resolve',
  location: 'resolve',
  identity_check: 'resolve',
  cart_cta: 'resolve',
  stuck: 'resolve',
  address: 'approve',
  approval: 'approve',
  outside_host: 'approve',
} as const satisfies { readonly [K in HandoffKind]: 'resolve' | 'approve' }

export const APPROVAL_FAMILY = {
  unit_price_over_cap: 'approve',
  total_over_cap: 'approve',
  unexpected_cart_line: 'approve',
  substitute: 'approve',
  coupon_side_effect: 'approve',
  commit_method_selected: 'commit',
} as const satisfies { readonly [K in ApprovalKind]: 'approve' | 'commit' }

export interface FamilyChoices {
  readonly listing: 'accept' | 'reject' | 'end'
  readonly resolve: 'take_over' | 'resume' | 'cannot' | 'end'
  readonly commit: 'take_over' | 'resume' | 'end'
  readonly approve: 'approve' | 'decline' | 'end'
  readonly payment: 'pay' | 'give_back' | 'do_not_buy' | 'paid' | 'not_paid'
}

export type AskFamily = keyof FamilyChoices
export type Choice = FamilyChoices[AskFamily]

export interface FamilyOutcomes {
  readonly listing: Exclude<ConfirmListingResult['decision'], 'auto_accepted'>
  readonly resolve: Extract<RequestHandoffResult['outcome'], 'resolved' | 'declined' | 'cancelled'>
  readonly commit: Extract<RequestHandoffResult['outcome'], 'declined' | 'cancelled'>
  readonly approve: Extract<RequestHandoffResult['outcome'], 'approved' | 'declined' | 'cancelled'>
  readonly payment: Extract<StopAtPaymentResult['outcome'], 'abandoned' | 'user_says_ordered' | 'user_says_not_ordered'>
}

export type AnswerRule<O extends string> = O extends 'resolved'
  ? { readonly kind: 'answer'; readonly outcome: O; readonly before: 'resume_required' }
  : { readonly kind: 'answer'; readonly outcome: O; readonly before: 'none' | 'resume_required' }

export interface ModeRule {
  readonly kind: 'mode'
  readonly call: 'take_over' | 'resume'
}

export type Rule<F extends AskFamily> = ModeRule | AnswerRule<FamilyOutcomes[F]>

export type AnswerTable = { readonly [F in AskFamily]: { readonly [C in FamilyChoices[F]]: Rule<F> } }

export const ANSWER_TABLE = {
  listing: {
    accept: { kind: 'answer', outcome: 'user_accepted', before: 'none' },
    reject: { kind: 'answer', outcome: 'user_rejected', before: 'none' },
    end: { kind: 'answer', outcome: 'cancelled', before: 'none' },
  },
  resolve: {
    take_over: { kind: 'mode', call: 'take_over' },
    resume: { kind: 'answer', outcome: 'resolved', before: 'resume_required' },
    cannot: { kind: 'answer', outcome: 'declined', before: 'none' },
    end: { kind: 'answer', outcome: 'cancelled', before: 'none' },
  },
  commit: {
    take_over: { kind: 'mode', call: 'take_over' },
    resume: { kind: 'answer', outcome: 'declined', before: 'resume_required' },
    end: { kind: 'answer', outcome: 'cancelled', before: 'none' },
  },
  approve: {
    approve: { kind: 'answer', outcome: 'approved', before: 'none' },
    decline: { kind: 'answer', outcome: 'declined', before: 'none' },
    end: { kind: 'answer', outcome: 'cancelled', before: 'none' },
  },
  payment: {
    pay: { kind: 'mode', call: 'take_over' },
    give_back: { kind: 'mode', call: 'resume' },
    do_not_buy: { kind: 'answer', outcome: 'abandoned', before: 'none' },
    paid: { kind: 'answer', outcome: 'user_says_ordered', before: 'none' },
    not_paid: { kind: 'answer', outcome: 'user_says_not_ordered', before: 'none' },
  },
} as const satisfies AnswerTable

export function familyOf(request: ControlRequest): AskFamily | 'auto' {
  throw new Error('not implemented')
}

export type AskNotice = 'browser_not_ready'

interface AskBase {
  readonly key: AskKey
  readonly chatId: string
  readonly toolUseId: string
  readonly askedAt: number
  readonly recovered: boolean
  readonly notice: AskNotice | null
}

export type OpenAsk =
  | (AskBase & { readonly family: 'listing'; readonly input: ConfirmListingInput; readonly phase: 'asking' })
  | (AskBase & { readonly family: 'resolve'; readonly input: RequestHandoffInput; readonly phase: 'asking' | 'taken_over' })
  | (AskBase & { readonly family: 'commit'; readonly input: RequestHandoffInput; readonly phase: 'asking' | 'taken_over' })
  | (AskBase & { readonly family: 'approve'; readonly input: RequestHandoffInput; readonly phase: 'asking' })
  | (AskBase & { readonly family: 'payment'; readonly input: StopAtPaymentInput; readonly phase: 'asking' | 'paying' })

export type ModeOwner =
  | { readonly kind: 'ask'; readonly key: AskKey; readonly choice: Choice }
  | { readonly kind: 'free' }
  | { readonly kind: 'handback' }
  | { readonly kind: 'start' }
  | { readonly kind: 'mount' }

export interface ModeCall {
  readonly seq: number
  readonly call: 'read' | 'take_over' | 'resume'
  readonly owner: ModeOwner
}

export interface FeedLine {
  readonly toolUseId: string
  readonly statusLine: string
  readonly outcome: ActionStatus
}

export interface ChatSlice {
  readonly task: TaskState | null
  readonly feedTaskId: string | null
  readonly feed: readonly FeedLine[]
  readonly seenStepId: string | null
}

export type ConsentGrant = 'loading' | 'absent' | 'granted'

export interface ConsentState {
  readonly grant: ConsentGrant
  readonly openFor: StartKey | null
  readonly noticeReady: boolean
}

export type StartFailure =
  | Exclude<StartOutcome, { readonly kind: 'started' } | { readonly kind: 'cancelled' }>
  | { readonly kind: 'cancel_failed' }
  | { readonly kind: 'consent_unavailable' }

export type StartPhase =
  | { readonly kind: 'idle'; readonly failure: StartFailure | null }
  | { readonly kind: 'starting' }
  | { readonly kind: 'cancelling' }
  | { readonly kind: 'done'; readonly outcome: 'started' | 'cancelled' }

export interface AgentUiState {
  readonly agent: AgentPhase
  readonly mode: NativeMode | 'unknown'
  readonly modeCall: ModeCall | null
  readonly modeSeq: number
  readonly freeTakeOver: boolean
  readonly freeNotice: AskNotice | null
  readonly asks: readonly OpenAsk[]
  readonly knownChats: readonly string[]
  readonly activeChat: string | null
  readonly chats: ReadonlyMap<string, ChatSlice>
  readonly route: string | null
  readonly consent: ConsentState
  readonly starts: ReadonlyMap<StartKey, StartPhase>
}

export type UiAction =
  | { readonly type: 'choose'; readonly key: AskKey; readonly choice: Choice }
  | { readonly type: 'free_take_over' }
  | { readonly type: 'free_resume' }
  | { readonly type: 'start_tapped'; readonly chatId: string; readonly toolUseId: string }
  | { readonly type: 'cancel_tapped'; readonly chatId: string; readonly toolUseId: string }
  | { readonly type: 'consent_agreed' }
  | { readonly type: 'consent_declined' }
  | { readonly type: 'route_focused'; readonly chatId: string }
  | { readonly type: 'route_blurred'; readonly chatId: string }

export interface ChatRead {
  readonly chatId: string
  readonly task: TaskState | null
  readonly step: StepView | null
}

export type SystemEvent =
  | { readonly type: 'ask_opened'; readonly request: ControlRequest }
  | { readonly type: 'ask_aborted'; readonly key: AskKey }
  | { readonly type: 'snapshot'; readonly agent: AgentPhase; readonly chats: readonly ChatRead[] }
  | { readonly type: 'chats_known'; readonly chatIds: readonly string[]; readonly activeChatId: string | null }
  | { readonly type: 'view_mounted' }
  | { readonly type: 'mode_changed'; readonly mode: NativeMode }
  | { readonly type: 'mode_replied'; readonly seq: number; readonly reply: ModeReply }
  | { readonly type: 'consent_loaded'; readonly granted: boolean }
  | { readonly type: 'start_settled'; readonly key: StartKey; readonly outcome: StartOutcome }
  | { readonly type: 'cancel_settled'; readonly key: StartKey; readonly outcome: CancelStartOutcome }

export type AgentUiEvent = (UiAction | SystemEvent) & { readonly at: number }

export type AgentUiEffect =
  | { readonly type: 'answer'; readonly key: AskKey; readonly answer: ControlAnswer }
  | { readonly type: 'take_over'; readonly seq: number }
  | { readonly type: 'resume'; readonly seq: number }
  | { readonly type: 'read_mode'; readonly seq: number }
  | { readonly type: 'start'; readonly key: StartKey; readonly request: StartRequest }
  | { readonly type: 'cancel_start'; readonly key: StartKey; readonly chatId: string; readonly toolUseId: string }
  | { readonly type: 'save_consent' }
  | { readonly type: 'open_run'; readonly chatId: string }

export interface Reduced {
  readonly state: AgentUiState
  readonly effects: readonly AgentUiEffect[]
}

export const MAX_USER_MS = 86_400_000
export const FEED_LIMIT = 50

export function initialState(noticeReady: boolean): AgentUiState {
  throw new Error('not implemented')
}

export function reduceAgentUi(state: AgentUiState, event: AgentUiEvent): Reduced {
  throw new Error('not implemented')
}

export function choicesOf(state: AgentUiState, ask: OpenAsk): readonly Choice[] {
  throw new Error('not implemented')
}

export function answerOf<A extends OpenAsk>(ask: A, outcome: FamilyOutcomes[A['family']], at: number): ControlAnswer {
  throw new Error('not implemented')
}

export type ComposerLock = 'start_open' | 'shopping'

export const STATUS_RULES = {
  created: { lock: 'start_open', watch: false },
  running: { lock: 'shopping', watch: true },
  needs_user: { lock: 'shopping', watch: true },
  at_payment: { lock: 'shopping', watch: true },
  user_paying: { lock: 'shopping', watch: true },
  awaiting_confirmation: { lock: null, watch: false },
  ordered: { lock: null, watch: false },
  abandoned: { lock: null, watch: false },
  aborted: { lock: null, watch: false },
  expired: { lock: null, watch: false },
  failed: { lock: null, watch: false },
} as const satisfies { readonly [S in TaskStatus]: { readonly lock: ComposerLock | null; readonly watch: boolean } }

export type Presentation =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'watch'; readonly chatId: string }
  | { readonly kind: 'take_over'; readonly chatId: string; readonly ask: AskKey | null }
  | { readonly kind: 'paying'; readonly chatId: string; readonly ask: AskKey }

export function presentationOf(state: AgentUiState): Presentation {
  throw new Error('not implemented')
}

export interface LayerInput {
  readonly presentation: Presentation
  readonly resuming: boolean
}

export function layerOf(state: AgentUiState): LayerInput {
  throw new Error('not implemented')
}

export type Surface =
  | { readonly kind: 'none' }
  | { readonly kind: 'consent' }
  | { readonly kind: 'ask'; readonly ask: OpenAsk; readonly task: TaskState | null; readonly choices: readonly Choice[]; readonly elsewhere: boolean }

export function surfaceOf(state: AgentUiState): Surface {
  throw new Error('not implemented')
}

export type Banner =
  | { readonly kind: 'ask'; readonly ask: OpenAsk; readonly choices: readonly Choice[] }
  | { readonly kind: 'free'; readonly canResume: boolean; readonly notice: AskNotice | null }

export function bannerOf(state: AgentUiState): Banner | null {
  throw new Error('not implemented')
}

export type StartCardView =
  | { readonly kind: 'unavailable'; readonly reason: 'no_agent' | 'halted' }
  | { readonly kind: 'waiting' }
  | {
      readonly kind: 'open'
      readonly task: TaskState
      readonly request: StartRequest | null
      readonly busy: 'starting' | 'cancelling' | 'consent' | null
      readonly failure: StartFailure | null
      readonly canStart: boolean
      readonly canCancel: boolean
    }
  | { readonly kind: 'closed'; readonly outcome: 'started' | 'cancelled' | 'gone'; readonly canWatch: boolean }

export const UNAVAILABLE_CARD: StartCardView = { kind: 'unavailable', reason: 'no_agent' }

export function startCardOf(state: AgentUiState, chatId: string, toolUseId: string, decoded: DecodedStart | null): StartCardView {
  throw new Error('not implemented')
}

export function startRequestOf(chatId: string, task: TaskState | null): StartRequest | null {
  throw new Error('not implemented')
}

export interface RunView {
  readonly agent: AgentPhase
  readonly task: TaskState | null
  readonly feed: readonly FeedLine[]
  readonly nowLine: string | null
  readonly canTakeOver: boolean
}

export function runViewOf(state: AgentUiState, chatId: string): RunView {
  throw new Error('not implemented')
}

export function composerLockOf(state: AgentUiState, chatId: string): ComposerLock | null {
  throw new Error('not implemented')
}

export function chatsToRead(state: AgentUiState): readonly string[] {
  throw new Error('not implemented')
}

export type PaymentFlag = 'total_over_limit' | 'unit_over_cap' | 'quantity_differs' | 'total_differs_from_lines'

export function paymentFlagsOf(input: StopAtPaymentInput, task: TaskState | null): readonly PaymentFlag[] {
  throw new Error('not implemented')
}

export const WATCH_FRACTION = 0.55

export type HiddenPlacement = 'transparent' | 'offscreen'

export const HIDDEN_PLACEMENT: HiddenPlacement = 'transparent'

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface LayerFrame {
  readonly opacity: 0 | 1
  readonly touches: boolean
  readonly accessible: boolean
  readonly clip: Rect
  readonly view: Rect
  readonly banner: boolean
}

export function frameOf(
  layer: LayerInput,
  screen: { readonly width: number; readonly height: number },
  insets: { readonly top: number; readonly bottom: number },
  bannerHeight: number,
  hidden: HiddenPlacement = HIDDEN_PLACEMENT,
): LayerFrame {
  throw new Error('not implemented')
}

export function watchHeight(screen: { readonly height: number }, insets: { readonly top: number }): number {
  throw new Error('not implemented')
}
```

Notes on the types:

- `OpenAsk` makes illegal phases unrepresentable. A listing or approve ask is only `asking`. Only `resolve` and `commit` reach `taken_over`. Only `payment` reaches `paying`. "A mode call in flight" is not a phase. It lives in the one `modeCall`.
- `FamilyOutcomes['commit']` has no `approved` (N22-D5). `FamilyOutcomes['payment']` has no `confirmation_seen` and no `cancelled` (N22-D8). `FamilyOutcomes['listing']` has no `auto_accepted`. Only row A1 builds `auto_accepted`, and only for verdict `exact`.
- `AnswerRule<'resolved'>` forces `before: 'resume_required'` (N22-D18). A table row with `outcome: 'resolved', before: 'none'` does not compile.
- `ANSWER_TABLE` uses `satisfies AnswerTable`. A new choice in `FamilyChoices` fails the build until the table has a rule for it.
- `AskKey` and `StartKey` are template literal types. A plain string does not fit, and the two keys do not mix.
- `AgentUiEvent` carries `at`. The store stamps it. The model never reads a clock.
- `DecodedStart` derives from the contract result type, so the history decode and the model use one union.
- `initialState(noticeReady)` is the only writer of `consent.noticeReady`. The store computes the value once at creation.

### Type sketch: `agent-ui-copy.ts`

```ts
import type { ActionStatus, ApprovalKind, HandoffKind, TaskStatus } from '../../agent/agent-contracts'
import type { AskFamily, AskNotice, Choice, ComposerLock, ListingVerdict, PaymentFlag, StartFailure } from './agent-ui-model'

export interface CardCopy {
  readonly title: string
  readonly body: string
}

export declare const HANDOFF_COPY: { readonly [K in HandoffKind]: CardCopy }
export declare const APPROVAL_COPY: { readonly [K in ApprovalKind]: CardCopy }
export declare const VERDICT_COPY: { readonly [V in Exclude<ListingVerdict, 'exact'>]: CardCopy }
export declare const CHOICE_LABEL: { readonly [C in Choice]: string }
export declare const BANNER_COPY: { readonly resolve: string; readonly commit: string; readonly payment: string; readonly free: string }
export declare const RECOVERED_COPY: { readonly [F in AskFamily]: string }
export declare const ACTION_STATUS_COPY: { readonly [S in ActionStatus]: string }
export declare const STATUS_COPY: { readonly [S in TaskStatus]: string }
export declare const PAYMENT_FLAG_COPY: { readonly [F in PaymentFlag]: string }
export declare const NOTICE_COPY: { readonly [N in AskNotice]: string }
export declare const COMPOSER_LOCK_COPY: { readonly [L in ComposerLock]: string }
export declare const START_CARD_COPY: Readonly<Record<StartCardKey, string>>
export declare const RUN_COPY: Readonly<Record<RunKey, string>>
export declare const SHEET_COPY: Readonly<Record<SheetKey, string>>
export declare const CONSENT_COPY: Readonly<Record<ConsentKey, string>>

export const UPI_FALLBACK = 'If no UPI app opens, choose the QR code or UPI ID option on the page.'
export const TAP_PAY = 'Tap Pay on the page. Kyaloon never pays for you.'

export function startFailureCopy(failure: StartFailure): string {
  throw new Error('not implemented')
}

export function fill(template: string, values: Readonly<Record<string, string>>): string {
  throw new Error('not implemented')
}
```

In this sketch, `declare const` marks a table. The section "Copy" gives every row. `StartCardKey`, `RunKey`, `SheetKey` and `ConsentKey` are the string unions of the keys in those sections. `fill` replaces `{name}` with the value. A missing value is a programming error: the copy test fills every template with its real fields and checks that no `{` stays.

### Type sketch: `agent-ui-store.ts`

```ts
import { parseContract } from '../../agent/agent-contracts'
import { modeReplyOf, type AgentBrowserModeNative } from '../../agent/browser/agentBrowser'
import type { AgentControls, AnswerFor, ControlAnswer, ControlRequest, ControlTool } from '../../agent/client'
import { OWNER_VALUES, noticeReady, type ConsentStore } from './consent-notice'
import { askKey, chatsToRead, initialState, reduceAgentUi, type AgentUiEffect, type AgentUiState, type AskKey, type SystemEvent, type UiAction } from './agent-ui-model'

export interface AgentUiDeps {
  readonly agent: AgentControls & { readonly userId: string }
  readonly native: AgentBrowserModeNative
  readonly consent: ConsentStore
  readonly debug: boolean
  readonly now: () => number
  readonly openRun: (chatId: string) => void
  readonly log: (event: string, fields: Record<string, unknown>) => void
}

export interface AgentUiStore {
  getState(): AgentUiState
  subscribe(listener: () => void): () => void
  dispatch(action: UiAction): void
  setChats(chatIds: readonly string[], activeChatId: string | null): void
  viewMounted(): void
  dispose(): void
}

export class AskAborted extends Error {}

export function isAnswerFor<T extends ControlTool>(tool: T, answer: ControlAnswer): answer is AnswerFor<T> {
  throw new Error('not implemented')
}

export function createAgentUiStore(deps: AgentUiDeps): AgentUiStore {
  throw new Error('not implemented')
}

export function agentUiFor(deps: AgentUiDeps): AgentUiStore {
  throw new Error('not implemented')
}
```

The shell:

```
createAgentUiStore(deps):
  state = initialState(noticeReady(OWNER_VALUES, deps.debug))
  waiters: Map<AskKey, Waiter[]>, Waiter = { settle(answer: ControlAnswer): void, abort(): void }
  disposed = false
  apply(event):
    if disposed: return
    before = chatsToRead(state)
    { state, effects } = reduceAgentUi(state, { ...event, at: deps.now() })
    notify listeners
    void runBatch(effects)
    if chatsToRead(state) has a chat that before did not have: readSnapshot()
  runBatch(effects): for each effect in order: await perform(effect); on a throw, log agent_ui.effect_failed and go on
  perform(effect):
    answer       -> list = waiters.get(key) ?? []; waiters.delete(key); each waiter.settle(effect.answer)
    take_over    -> apply mode_replied { seq, reply: await modeReplyOf(deps.native.takeOver()) }
    resume       -> apply mode_replied { seq, reply: await modeReplyOf(deps.native.resume()) }
    read_mode    -> apply mode_replied { seq, reply: await modeReplyOf(deps.native.getMode()) }
    start        -> apply start_settled { key, outcome: await deps.agent.start(request) }
    cancel_start -> apply cancel_settled { key, outcome: await deps.agent.cancelStart(chatId, toolUseId) }
    save_consent -> await deps.consent.save(deps.agent.userId, deps.now()); on failure log, do not throw
    open_run     -> deps.openRun(chatId)
  function answer<R extends ControlRequest>(request: R, signal: AbortSignal): Promise<AnswerFor<R['tool']>>
    key = askKey(request.chatId, request.toolUseId)
    tool: R['tool'] = request.tool
    return new Promise((resolve, reject) =>
      if signal.aborted: reject(new AskAborted()); return
      waiter = { settle: (a) => { if isAnswerFor(tool, a): resolve(a) }, abort: () => reject(new AskAborted()) }
      waiters.set(key, [...(waiters.get(key) ?? []), waiter])
      signal.addEventListener('abort', () =>
        rest = (waiters.get(key) ?? []) without waiter
        rest is empty ? waiters.delete(key) : waiters.set(key, rest)
        waiter.abort()
        if rest is empty: apply ask_aborted { key }
      , { once: true })
      apply ask_opened { request })
  readSnapshot(): apply snapshot { agent: deps.agent.phase(), chats: chatsToRead(state).map(id => ({ chatId: id, task: deps.agent.task(id), step: deps.agent.lastStep(id) })) }
  on create:
    detachUi = deps.agent.attachUi({ answer })
    unsubscribe = deps.agent.subscribe(readSnapshot)
    modeListener = deps.native.addListener('onModeChange', e => parse e.mode with NativeMode, then apply mode_changed)
    deps.consent.load(deps.agent.userId) -> apply consent_loaded { granted }, on failure consent_loaded { granted: false }
    readSnapshot()
  dispatch(action) = apply(action)
  setChats(ids, active) = apply chats_known { chatIds: ids, activeChatId: active }, then readSnapshot()
  viewMounted() = apply view_mounted
  dispose(): disposed = true, detachUi(), unsubscribe(), modeListener.remove()
```

Key points of the shell:

- The port is a named generic function (context 6, constraint 4). The waiter narrows each answer with `isAnswerFor`, so the code needs no cast (N22-D48).
- The store rejects a waiter only on an abort (N22-D16). The client then returns `ABORTED` (`agentClient.ts:495`). `dispose()` rejects nothing, because a rejection without an abort sends `cancelled`.
- There is no boot read of the mode (N22-D17). `viewMounted()` starts the first read.
- `modeReplyOf` never rejects. It resolves once, with `failed` after the backstop. So each mode call gets exactly one `mode_replied`.
- `agentUiFor` keeps one store per `deps.agent` object in a `WeakMap` (N22-D36).
- `chatsToRead` is `knownChats`, plus the chats of open asks, plus the route chat. The store reads again when that set grows, so an ask for a chat that `ChatProvider` has not loaded still gets its task facts.

### Type sketch: `consent-notice.ts`

```ts
import { canonicalJson, parseContract } from '../../agent/agent-contracts'
import { userDataStoreKey, type KeyStore } from '../../agent/browser/dataStore'

export type NoticeBlock =
  | { readonly kind: 'title'; readonly text: string }
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'list'; readonly heading: string; readonly items: readonly string[] }
  | { readonly kind: 'note'; readonly text: string }

export interface OwnerValues {
  readonly providerRetention: string | null
  readonly privacyPolicyUrl: string | null
}

export const OWNER_VALUES: OwnerValues = { providerRetention: null, privacyPolicyUrl: null }
export const OWNER_VALUE_MARKER = '[owner value missing]'
export const MODEL_PROVIDER = 'Cloudflare Workers AI'
export const CONTACT_EMAIL = 'support@kyaloon.com'

export function noticeBlocks(values: OwnerValues): readonly NoticeBlock[] {
  const retention = values.providerRetention ?? OWNER_VALUE_MARKER
  return [
    { kind: 'title', text: 'Let Kyaloon shop for you' },
    {
      kind: 'paragraph',
      text: "Kyaloon can open a store's website in this app, add the product you chose to your cart, and fill in checkout for you. You check the order and tap Pay yourself. Kyaloon never pays for you.",
    },
    {
      kind: 'list',
      heading: 'What the agent uses, and why',
      items: [
        "Your saved details: your name, phone number, email, and delivery addresses with their map pins. The agent types them into the store's checkout form.",
        'The store pages that the agent works on. They can show your name, address, and phone number. Our AI reads them to find your product and to fill in checkout.',
        'Sometimes a picture of the page, with private fields hidden.',
        'The product, pack, price, and what is in your cart.',
        'Your map pin, to check which quick-delivery stores deliver to you.',
        'A record of each step, with the store pages. We use it to fix problems and to test and improve the agent.',
        'Your order details after you pay: the store, order number, items, total, and the text of the confirmation page. We use them to show your orders, to help you if something goes wrong, and to check store commissions.',
      ],
    },
    {
      kind: 'list',
      heading: 'What Kyaloon never gets',
      items: ['Your store passwords and OTPs.', 'Your card number, expiry date, CVV, UPI PIN, and UPI ID.', 'Your PAN and Aadhaar numbers.'],
    },
    {
      kind: 'paragraph',
      text: 'You type these yourself when the store asks for them. Our AI never sees them. Your store logins stay on your phone, and Kyaloon never saves a payment method.',
    },
    {
      kind: 'list',
      heading: 'Who gets this data',
      items: [
        'Cloudflare runs our servers and the agent.',
        `${MODEL_PROVIDER} runs the AI model. It reads the store pages and your saved details.`,
        'TypeSafe checks each step against what you asked for. It sees the step, the product, and short button labels. It also sees a detail that a step types, such as your address. It does not see the whole page.',
        'Supabase and Railway store and move our data.',
        'The store gets your checkout details and uses them under its own privacy policy.',
        'When we check stock, Blinkit and Zepto get your map pin, without your name, through a proxy company.',
      ],
    },
    { kind: 'paragraph', text: 'These companies can process data outside India, for example in Singapore or the US.' },
    {
      kind: 'list',
      heading: 'How long we keep it',
      items: [
        'Your saved details: until you delete them.',
        'Step records: 90 days during the beta, then 1 year.',
        'A short log of each step, with no page text: 1 year, because the law asks for it.',
        'Order records: until you delete them or turn off the agent.',
        `${MODEL_PROVIDER} keeps page text for ${retention}.`,
      ],
    },
    {
      kind: 'list',
      heading: 'Your choices',
      items: [
        'Change or delete your saved details at any time in Settings → Your details.',
        'Turn off the agent at any time in Settings → Privacy. It stops at once. We delete your agent data within 30 days, except what the law makes us keep.',
        `Ask for a copy of your data, or ask us to correct or delete it: ${CONTACT_EMAIL}.`,
        'If we do not solve a problem, you can complain to the Data Protection Board of India.',
      ],
    },
    { kind: 'note', text: 'You must be 18 or older to use the agent.' },
  ]
}

export interface BuyingAgentNotice {
  readonly purpose: 'buying_agent'
  readonly version: '1.0'
  readonly locale: 'en'
  readonly sha256: string
  readonly blocks: readonly NoticeBlock[]
  readonly links: { readonly privacy_policy_url: string | null; readonly contact_email: string }
}

export const NOTICE_SHA256 = '<64 hex characters, computed in task K4 and checked by consent-notice.test.ts>'

export const BUYING_AGENT_NOTICE: BuyingAgentNotice = {
  purpose: 'buying_agent',
  version: '1.0',
  locale: 'en',
  sha256: NOTICE_SHA256,
  blocks: noticeBlocks(OWNER_VALUES),
  links: { privacy_policy_url: OWNER_VALUES.privacyPolicyUrl, contact_email: CONTACT_EMAIL },
}

export function canonicalNoticeJson(blocks: readonly NoticeBlock[]): string {
  throw new Error('not implemented')
}

export function noticeReady(values: OwnerValues, debug: boolean): boolean {
  throw new Error('not implemented')
}

export interface ConsentStore {
  load(userId: string): Promise<boolean>
  save(userId: string, at: number): Promise<void>
}

export function consentKey(userId: string): string | null {
  throw new Error('not implemented')
}

export function isCurrentGrant(stored: string | null): boolean {
  throw new Error('not implemented')
}

export function consentStoreOf(secure: KeyStore): ConsentStore {
  throw new Error('not implemented')
}
```

Rules:

- The blocks above are the node 08 section 4.1 text word for word, with three substitutions. `MODEL_PROVIDER` becomes "Cloudflare Workers AI". `PROVIDER_RETENTION` becomes the owner value, or `OWNER_VALUE_MARKER` while the value is null. The contact email is the one in the source. The notice links "Read our privacy policy" to `privacyPolicyUrl`. The Hindi link stays out until a Hindi text exists.
- `canonicalNoticeJson` parses the blocks as `JsonValue` and returns `canonicalJson` of the result, the pattern of `fake-native.ts:70-74`. `NOTICE_SHA256` is the committed hex SHA-256 of that text. The test computes it with `node:crypto`. The app does no hashing at run time.
- `noticeReady(values, debug)` is true when `debug` is true, or when the owner gives both values. A Release build with a null value cannot open the notice and cannot start (N22-D21). A Debug build shows the marker text in the notice.
- When the owner sets a value, the blocks change, so `NOTICE_SHA256` must change. The hash test fails until it does. A grant from a build with the marker does not count after the change (08-R9).
- The grant record is `{ purpose: 'buying_agent', version: '1.0', sha256, granted_at }` as JSON under `agent_consent.buying_agent.<userId>`. `consentKey` returns null when `userDataStoreKey(userId)` is null. A null key loads as absent and saves nothing. The in-memory grant still holds for the session.
- `isCurrentGrant` parses the stored JSON at the boundary. A grant counts only when the purpose, the version and the hash match `BUYING_AGENT_NOTICE`.

### Type sketch: the mode boundary in `agentBrowser.ts` and the module

```ts
export interface AgentBrowserModeNative {
  takeOver(): Promise<string>
  resume(): Promise<string>
  getMode(): Promise<string>
  addListener(event: 'onModeChange', listener: (event: { mode: string }) => void): { remove(): void }
}

export type ModeReply = { readonly kind: 'mode'; readonly mode: NativeMode } | { readonly kind: 'no_view' } | { readonly kind: 'failed' }

export function readModeReply(text: string): ModeReply {
  throw new Error('not implemented')
}

export function modeReplyOf(reply: Promise<string>, backstopMs: number = QUICK_CALL_BACKSTOP_MS): Promise<ModeReply> {
  throw new Error('not implemented')
}
```

- `readModeReply` calls `unwrap('NativeMode', text)`. An `AgentBrowserError` with code `no_view` gives `no_view`. Every other error gives `failed`. This is the boundary parse of the native reply.
- `modeReplyOf` races the reply against the backstop with `withBackstop` (`agentBrowser.ts:91-105`). A rejection or a timeout gives `failed`. It never rejects.

`modules/agent-browser/index.ts`:

```ts
export interface AgentBrowserNativeModule extends AgentBrowserNative, AgentBrowserModeNative {
  timeSignals(json: string): Promise<string>
  addListener(event: 'onModeChange', listener: (event: { mode: string }) => void): { remove(): void }
  addListener(event: 'onProcessTerminated', listener: (event: { reloaded: boolean }) => void): { remove(): void }
}
```

`resume()` and `getMode()` now come from the two parents. Both parents declare `getMode()` with the same signature.

### Type sketch: the Swift additions

`AgentBrowserController.swift`, next to `resume()` (`AgentBrowserController.swift:73-75`):

```swift
public func takeOver() {
  mode.set(.user)
}
```

`AgentBrowserModule.swift`, next to `resume` (`AgentBrowserModule.swift:36-40`):

```swift
AsyncFunction("takeOver") { () -> String in
  DispatchQueue.main.sync { AgentBrowserController.current?.takeOver() }
  return Self.withBridge { $0.getMode() }
}
.runOnQueue(Self.work)
```

With no current view, the function returns the `no_view` envelope and changes no mode. `ModeState.set` notifies only on a change (`Ports.swift:22-29`), and the observer sends `onModeChange` on main (`AgentBrowserController.swift:57-59`). A new XCTest in `AgentBrowserWebKitTests.swift` checks `takeOver()` next to the touch test (`AgentBrowserWebKitTests.swift:54-71`).

### Type sketch: the fake native additions (`src/agent/client/testing/fake-native.ts`)

```ts
export type ModeFailure = 'no_view' | 'unresponsive'

export interface FakeNative {
  forProcess(process: number): AgentBrowserNative
  kill(process: number): void
  release(id?: string): void
  touch(afterAction: number): void
  failNext(code: FakeFailure): void
  answerWith(golden: string): void
  steps(toolUseId: string): number
  loads(requestId: string): number
  held(): number
  modeFor(process: number): AgentBrowserModeNative
  touchPage(process: number): void
  failModeNext(code: ModeFailure): void
  mode(process: number): NativeMode
}
```

Rules:

- Each process has its own mode, `agent` by default. A new process ID starts in `agent`, as Swift does after a kill (context 3.8, item 6).
- `forProcess(p).getMode()` returns the mode of process `p`.
- A step that the fake answers while the mode is `user` refuses every action with `refused_user_control/user_control` and the withheld page (`StepRunner.swift:154-156`, `:432`).
- `observe` in user mode answers the withheld page of `StepReply.takeover.json`.
- `loadUrl` in user mode answers the `LoadUrlReply` `{ ok: false, error: 'user_control', page }` with the withheld page, as Swift does (`StepRunner.swift:119-121`). The client takes `.page` of any reply (`agentClient.ts:607`), so without N22-D19 the Start result carries a withheld page.
- `modeFor(p).takeOver()` and `resume()` log a native entry with op `takeOver` or `resume`, and set the mode. They send `onModeChange` to the listeners of `p` only on a change. Then they return the mode envelope.
- `touchPage(p)` sets `user` only from `agent`, like the recognizer (`AgentBrowserController.swift:53-56`), and sends the event.
- `failModeNext('no_view')` makes the next mode call return the `no_view` envelope with no mode change. `failModeNext('unresponsive')` makes it never settle.
- `touch(afterAction)` keeps its one-shot meaning for the node 21 tests.
- `log.ts`: `NativeOp` gains `'takeOver' | 'resume'`.

`src/agent/client/testing/control-seeds.ts`:

```ts
export declare const HANDOFF_SEEDS: { readonly [K in HandoffKind]: RequestHandoffInput }
export declare const APPROVAL_SEEDS: { readonly [A in ApprovalKind]: RequestHandoffInput }
export declare const LISTING_SEEDS: { readonly [V in ConfirmListingInput['verdict']]: ConfirmListingInput }
export declare const PAYMENT_SEEDS: { readonly plain: StopAtPaymentInput; readonly flagged: StopAtPaymentInput }
```

Each seed passes its contract schema and the `checkHandoffInput` refinement (C:3121-3131). The seeds for `cart_cta`, `stuck` and `commit_method_selected` carry `target_ref`. The `outside_host` seed carries `host`. Kind `approval` carries `approval`, and `HANDOFF_SEEDS.approval` uses `unit_price_over_cap`. `PAYMENT_SEEDS.plain` is one line of 2499 with total 2499. `PAYMENT_SEEDS.flagged` has quantity 2 at 1700 (line total 3400), fees 40 and total 3500. Against the rig settings (3000) it shows `total_over_limit`, `quantity_differs` and `total_differs_from_lines`. Every total stays under the lab and rig cap of 5000 (`src/agent/browser/lab.ts:56`).

### Type sketch: the lab Worker commands (`src/agent/client/testing/lab-worker.ts`)

```ts
export const LAB_COMMANDS = ['task', 'step', 'step-drop-ack', 'status', 'listing', 'handoff', 'approval', 'pay'] as const

export interface LabLine {
  readonly name: LabCommand
  readonly args: readonly string[]
}

export function parseLabLine(line: string): LabLine | null {
  throw new Error('not implemented')
}
```

| Command | Issues | Input |
|---|---|---|
| `listing <verdict>` | `confirm_listing` | `LISTING_SEEDS[verdict]` |
| `handoff <kind>` | `request_handoff` | `HANDOFF_SEEDS[kind]` |
| `approval <approval>` | `request_handoff` kind `approval` | `APPROVAL_SEEDS[approval]` |
| `pay` | `stop_at_payment` | `PAYMENT_SEEDS.plain` |
| `pay flagged` | `stop_at_payment` | `PAYMENT_SEEDS.flagged` |

Today the lab matches the whole trimmed line against `LAB_COMMANDS` (`lab-worker.ts:147-152`). `parseLabLine` splits the line into words and checks the argument against the seed table keys. A bad argument writes one error line with the allowed values. The fake Worker issues only while the task is `running`, or `at_payment` for `stop_at_payment` (`fake-worker.ts:936-937`). So `pay` is the last command of a run.

### The transition table

`reduceAgentUi(state, event)` runs the first row that matches, then runs one normalization step. A row with no effect column sends no effect.

Shorthand:

- "Answer X" means: remove the ask, set `freeTakeOver = false`, and emit `answer` with `answerOf(ask, X, at)`.
- "Open C for O" means: `modeSeq + 1`, `modeCall = { seq: modeSeq + 1, call: C, owner: O }`, and emit the effect C with that `seq`.
- "rule" means `ANSWER_TABLE[ask.family][choice]`.

`answerOf(ask, outcome, at)`:

- Listing: `{ tool: 'confirm_listing', decision: outcome }`.
- Handoff (`resolve`, `commit`, `approve`): `{ tool: 'request_handoff', outcome, user_ms: clamp(round(at - askedAt), 0, MAX_USER_MS) }`, plus `host_approved: input.host` only for kind `outside_host` with outcome `approved`.
- Payment: `{ tool: 'stop_at_payment', outcome }`.

**Ask rows.**

| # | State | Event | Guard | Next | Effects |
|---|---|---|---|---|---|
| A1 | no ask with the key | `ask_opened` | `confirm_listing`, verdict `exact` | no change | `answer` with decision `auto_accepted` |
| A2 | no ask with the key | `ask_opened` | control `user` with a hold that no ask owns (`free` or `stopped`), no ask held, no mode call in flight, and `TAKES_USER_HOLD[family]` (`resolve`, `commit`) | append the ask in phase `taken_over`. A `free` hold ends, and a `stopped` hold stays under the ask (N22-R25, N22-R65, N22-R80) | |
| A3 | removed (N22-R25) | | | A payment ask opens in `asking` by row A4 also during a free take-over. | |
| A4 | no ask with the key | `ask_opened` | otherwise | append the ask in phase `asking`, `askedAt = at`, `recovered` from the request | |
| A5 | ask with the key | `ask_opened` | | no change | |
| A6 | ask with the key | `ask_aborted` | | remove the ask. If the ask held user mode, its hold becomes `{ kind: 'stopped', chatId }` (N22-R27) | |
| A7 | ask `a` | `choose c` | `c` not in `choicesOf(a)`, or `c` needs a mode call while a mode call is in flight or another ask is held (N22-R65) | no change | |
| A8 | ask `a` | `choose c` | rule is mode C | open C for `ask(a.key, c)` | C |
| A9 | ask `a` | `choose c` | rule is an answer with `before: 'resume_required'` | open `resume` for `ask(a.key, c)` | `resume` |
| A10 | ask `a` | `choose c` | rule is an answer with `before: 'none'` | answer `rule.outcome`. A `free` hold ends, and a `stopped` hold stays (N22-R65) | `answer` |

**Mode reply rows.** `mode_replied { seq, reply }`.

| # | Guard | Next | Effects |
|---|---|---|---|
| M1 | `modeCall` is null or `modeCall.seq !== seq` | no change | |
| M2 | always, before the rows below | `modeCall = null`. The newer action is `modeCall.event` when its generation is above the generation of the reply (N22-R78). For a reply with no generation (`no_view`, `failed`), the newer action is the event when it goes against the target of the call (`take_over` targets `user`, `resume` targets `agent`, a read has no target). The judged reply is the newer action, else the reply. The control learns the newer action, else the reply mode, else the echo event, and `modeGen` takes its generation. A move out of `user` drops every hold (N22-R23, N22-R28) | |
| M3 | owner `mount`, reply not `mode` | `mode = 'unknown'` | |
| M3a | owner `mount`, reply mode `user` with a generation above `modeGen`, no newer action | the reply is an unseen touch: control `user`, and `takenOver` picks the holder, as rows E3 and E5 do (N22-R78) | |
| M4 | owner `ask(k, c)`, no ask with key `k` | only M2 | |
| M5 | owner `ask(k, take_over or pay)`, judged mode `user` | `resolve` or `commit` to `taken_over`, `payment` to `paying`, `notice = null`. A `free` hold ends, and a `stopped` hold stays under the ask. If another ask is already held, `k` goes back to `asking` with `notice = null` (N22-R65, N22-R80) | |
| M6 | owner `ask(k, take_over or pay)`, other reply | `notice = 'browser_not_ready'` | |
| M7 | owner `ask(k, c)`, rule of `c` is an answer, no newer action, reply mode `agent` (the reply of the call itself, never an event, N22-R24, N22-R78) | answer `rule.outcome` | `answer` |
| M8 | owner `ask(k, c)`, rule of `c` is an answer, other reply | phase stays `taken_over`, `notice = 'browser_not_ready'` | |
| M9 | owner `ask(k, give_back)`, reply mode `agent` | `payment` back to `asking`, `notice = null` | |
| M10 | owner `ask(k, give_back)`, other reply | phase stays `paying`, `notice = 'browser_not_ready'` | |
| M11 | owner `free`, call `take_over`, judged mode `user` | control `user` with hold `{ kind: 'free', chatId }`, `freeNotice = null`. A login or commit ask in `asking` takes the hold instead (`takenOver`) | changed by N22-R53 and N22-R57 |
| M12 | owner `free`, call `take_over`, other reply | `freeNotice = 'browser_not_ready'` | |
| M13 | owner `free`, call `resume`, judged mode `agent` | control `agent` (the hold ends with it), `freeNotice = null` | |
| M14 | owner `free`, call `resume`, other reply | `freeNotice = 'browser_not_ready'` | |
| M15 | owner `handback`, the control did not learn `agent` and no touch came after the resume | control `unknown` (N22-R28) | |
| M16 | owner `start(key)`, judged reply not mode `agent` | phase of `key` from `starting` (wait `mode`) to `idle` with failure `unavailable not_ready` (N22-R29) | |

**Mode event and free rows.**

| # | State | Event | Guard | Next | Effects |
|---|---|---|---|---|---|
| E1 | any | `mode_changed m` | the generation of `m` is at or below the known generation (`modeCall.event.gen`, else `modeGen`), or `modeCall === null` and `m === mode` | no change, except that `modeGen` takes the generation of `m` when it is above (N22-R78) | |
| E2 | `modeCall !== null` | `mode_changed m` | the generation of `m` is above the known generation | `modeCall.event = m` only, with its generation. The control changes at the reply (N22-R23, N22-R78) | |
| E3 | `modeCall === null` | `mode_changed user` | an ask in `asking` with `TAKES_USER_HOLD[family]` | control `user`, the first such ask to `taken_over` | |
| E4 | removed (N22-R25) | | | A touch never moves a payment ask to `paying`. Row E5 applies. | |
| E5 | `modeCall === null` | `mode_changed user` | no such ask | control `user` with hold `free` | |
| E6 | `modeCall === null` | `mode_changed agent` | | control `agent`, every `taken_over` or `paying` ask back to `asking` | |
| F1 | `canFreeTakeOver`: `modeCall === null`, control mode not `user` | `free_take_over` | presentation `watch`, surface `none` | open `take_over` for `free` | `take_over` |
| F2 | `canFreeResume`: `modeCall === null`, a hold that no ask owns | `free_resume` | | hold `free`: open `resume` for `free`. Hold `stopped`: drop the hold, so normalization hands back only while the agent runs (N22-R27) | `resume` or none |
| V1 | `modeCall === null` | `view_mounted` | | open `read` for `mount` | `read_mode` |
| V2 | `modeCall !== null` | `view_mounted` | | no change | |

In F1, mode `unknown` passes the guard (N22-D17).

**Start and consent rows.** `key = startKey(chatId, toolUseId)`, `request = startRequestOf(chatId, task of chatId)`, `phase = starts.get(key)`. "Idle" means no phase or phase `idle`. "Start effects" means `[resume, start]` with open `resume` for `start` when `mode === 'user'` and `modeCall === null`, else `[start]` (N22-D19).

| # | Event | Guard | Next | Effects |
|---|---|---|---|---|
| S1 | `start_tapped` | `agent !== 'running'` or `request === null` | no change | |
| S2 | `start_tapped` | grant `loading`, or phase not idle | no change | |
| S3 | `start_tapped` | `!noticeReady` | phase `idle` with failure `consent_unavailable` | |
| S4 | `start_tapped` | grant `absent` | `consent.openFor = key` | |
| S5 | `start_tapped` | grant `granted` | phase `starting`, wait `mode` | none. The Start pass sends it (N22-R29). The pass waits while `holdsUser` is true, and opens a Start resume only from control `unknown` (changed by N22-R52) |
| S6 | `consent_agreed` | `openFor === null` | no change | |
| S7 | `consent_agreed` | request not null, phase idle | `openFor = null`, phase `starting`, wait `consent` | `save_consent` (N22-R32) |
| S8 | `consent_agreed` | otherwise | `openFor = null` | `save_consent` |
| S9 | `consent_declined` | | `openFor = null` | |
| S10 | `start_settled started` | phase `starting`, `cancelling` or `idle` | phase `done started` from `starting`, else `done cancel_late` | `open_run` with the chat of the event (N22-R30) |
| S11 | `start_settled cancelled` | phase `starting` or `cancelling` | phase `done cancelled` | |
| S12 | `start_settled refused or unavailable` | phase `starting` | phase `idle` with that failure | |
| S13 | `start_settled` | otherwise | no change | |
| S14 | `cancel_tapped` | `agent === 'running'`, phase idle or `starting` | phase `cancelling`, `openFor = null` if it was this key | `cancel_start` |
| S15 | `cancel_settled cancelled` | phase `cancelling` | phase `done cancelled` | |
| S16 | `cancel_settled already_answered` | phase `cancelling` | phase `idle`, no failure | |
| S17 | `cancel_settled unavailable` | phase `cancelling` | phase `idle`, failure `cancel_failed` | |
| S18 | `consent_loaded g` | grant `loading` | grant `granted` or `absent` | |
| S19 | `consent_saved ok` | | grant `granted`, every Start in wait `consent` to wait `mode` (N22-R32) | |
| S20 | `consent_saved not ok` | | grant stays, every Start in wait `consent` to `idle` with failure `consent_save_failed` (N22-R32) | |

**Other rows.**

| # | Event | Next |
|---|---|---|
| O1 | `snapshot` | Set `agent`. For each read, set `task`. If `task?.task_id !== feedTaskId`, reset the feed, set `feedTaskId`, and set `seenStepId` to the current step ID, so a step of an older task never enters the new feed. Else if `step !== null` and `step.toolUseId !== seenStepId`, append a feed line (outcome: the first status that is not `ok`, else `ok`), keep the newest `FEED_LIMIT` lines, and set `seenStepId`. If `agent !== 'running'`, set `openFor = null`. |
| O2 | `chats_known` | Set `knownChats` and `activeChat`. |
| O3 | `route_focused c` | `route = c`. |
| O4 | `route_blurred c` | `route = null` if `route === c`. |

**Normalization** runs after every row:

```
pageKept:   a hold { kind: 'free', chatId } becomes { kind: 'stopped', chatId }
            when agent !== 'running' or its chat is not watched (N22-R53)
handedBack: if agent === 'running' and mode === 'user' and modeCall === null and not holdsUser(state):
              open resume for handback
              effects = [resume, ...effects]
startsSent: keeps every waiting Start while holdsUser(state) is true,
            opens a Start resume only from control unknown, and sends each
            waiting Start with the request of its current open Start (N22-R52, N22-R63)
holdsUser(state) = some ask in phase taken_over or paying, or control.hold !== null
liveChat(state) = the route chat if STATUS_RULES[its status].watch,
                  else the first known chat with STATUS_RULES[status].watch, else null
```

The three steps run in this order after every row (`reduceAgentUi`).

This rule returns the view to the agent when the last reason for user mode ends. The reasons end on an answer, an abort, a final task or a stop. Because the rule puts `resume` first, "I paid", "I cannot do this" and "End task" send `[resume, answer]` in that order (N22-D29). A failed hand-back sets `mode = 'unknown'` (M15), so the rule does not loop on a missing view.

### Selectors

`choicesOf(ask)`. A choice marked * needs `modeCall === null` to act. It always keeps its slot. The surface and the banner leave it out of `enabled` and set `pending` while a mode call runs (N22-R26).

| Family and phase | Choices |
|---|---|
| `listing` `asking` | `accept`, `reject`, `end` |
| `resolve` `asking` | `take_over`*, `cannot`, `end` |
| `resolve` `taken_over` | `resume`*, `cannot`, `end` |
| `commit` `asking` | `take_over`*, `end` |
| `commit` `taken_over` | `resume`*, `end` |
| `approve` `asking` | `approve`, `decline`, `end` |
| `payment` `asking`, not recovered | `pay`*, `do_not_buy` |
| `payment` `asking`, recovered | `paid`, `not_paid`, `pay`* |
| `payment` `paying` | `paid`, `not_paid`, `give_back`* |

The views render exactly `choicesOf`. Row A7 checks the same list again. One function is the source for both.

`presentationOf(state)`:

```
owned = first ask in phase taken_over or paying, unless modeCall is a resume owned by that ask
if owned is payment: paying { chatId, ask }
if owned: take_over { chatId, ask }
if mode === 'user' and freeTakeOver and modeCall is not a resume owned by free and liveChat !== null:
  take_over { chatId: liveChat, ask: null }
if route !== null and STATUS_RULES[task(route).status].watch: watch { chatId: route }
hidden
```

Two facts follow. The user frame starts only after the native mode is `user`, because a reply or an event confirms it. The user frame ends when the resume starts, while the mode is still `user`. So the view changes its size only while the step engine refuses every action (`StepRunner.swift:154-156`). A model property test checks this.

`layerOf(state)` is `{ presentation: presentationOf(state), resuming: modeCall?.call === 'resume' }`.

`surfaceOf(state)`:

```
if consent.openFor !== null: consent
p = presentationOf(state)
if p is paying, or p is take_over with an ask: none     (the banner owns the controls)
ask = first ask in phase asking
if ask: ask { ask, task: chats.get(ask.chatId)?.task ?? null, choices: choicesOf(state, ask),
              elsewhere: ask.chatId !== (route ?? activeChat) }
none
```

The surface shows one thing at a time. Other asks wait in arrival order. During a free take-over, a listing or approve ask still shows its sheet.

`bannerOf(state)`: `ask` with `choicesOf` for an owned take-over or paying ask, `free` for a free take-over with `canResume = modeCall === null`, else null.

`startCardOf(state, chatId, toolUseId, decoded)`:

```
if agent !== 'running': unavailable halted
key = startKey(chatId, toolUseId); phase = starts.get(key); task = chats.get(chatId)?.task ?? null
canWatch = task !== null and STATUS_RULES[task.status].watch
if phase is done: closed { outcome: phase.outcome, canWatch }
if task holds the open Start for toolUseId (status created, pending.phase start, pending.tool_use_id equal):
  open { task, request: startRequestOf(chatId, task), busy, failure: phase idle failure or null,
         canStart: grant !== 'loading' and request !== null and phase is idle,
         canCancel: phase is idle or starting }
if decoded !== null: closed { outcome: decoded === 'contract_mismatch' ? 'gone' : decoded, canWatch }
if task === null: waiting
closed { outcome: 'gone', canWatch }
```

`busy` is `consent` when `consent.openFor` is this key, `starting` in phase `starting` or while `task.start_grant` exists, and `cancelling` in phase `cancelling`.

`startRequestOf(chatId, task)` (N22-D10):

```
if task is null or task.status !== created or task.pending?.phase !== start or task.start_grant !== undefined: null
target = first t in task.spec.targets with t.policyMode === 'agent'
if no target: null
settings = { ...DEFAULT_TASK_SETTINGS, max_total_inr: min in paise of DEFAULT_TASK_SETTINGS.max_total_inr and task.spec.caps.max_total_inr }
{ chatId, toolUseId: task.pending.tool_use_id, targetId: target.targetId, settings }
```

`runViewOf(state, chatId)` gives the task, the feed, `nowLine` and `canTakeOver`.

- `nowLine` is the `status_line` (or `summary_line`) of the open ask of this chat. Else it is `RUN_COPY.working` while the status is `running`. Else it is null.
- `canTakeOver` needs presentation `watch` for this chat, `modeCall === null`, `mode !== 'user'`, `!freeTakeOver` and surface `none`.

`composerLockOf(state, chatId)` is `STATUS_RULES[task.status].lock` for the chat task, else null (N22-D12, N22-D51).

`paymentFlagsOf(input, task)`, in paise with `toPaise`:

- `total_over_limit` when `task.settings` is not null and `total_inr > settings.max_total_inr`. The Worker screens the caps (`kyaloonAI:src/buying/runtime.ts:93-103`) but not the settings.
- `unit_over_cap` when a line has `unit_price_inr > spec.caps.max_unit_price_inr`.
- `quantity_differs` when the sum of line quantities is not `spec.caps.quantity`.
- `total_differs_from_lines` when the sum of line totals plus fees minus discount differs from `total_inr` by more than 100 paise.
- With `task === null`, only `total_differs_from_lines` applies.

### `frameOf` and the hidden placement

`W` and `H` are the window size. `top` and `bottom` are the safe area insets. `banner` is the measured banner height. `touches` is false in every row while `layer.resuming` is true (N22-D23).

| Presentation | `opacity` | `touches` | `accessible` | `clip` | `view` (relative to `clip`) | `banner` |
|---|---|---|---|---|---|---|
| `hidden`, `transparent` | 0 | false | false | `{0, top, W, H - top}` | `{0, 0, W, H - top}` | false |
| `hidden`, `offscreen` | 1 | false | false | `{W, top, W, H - top}` | `{0, 0, W, H - top}` | false |
| `watch` | 1 | false (N22-R34) | false (N22-R34) | `{0, top, W, watchHeight}` | `{0, 0, W, H - top}` | false |
| `take_over`, `paying` | 1 | true | true | `{0, 0, W, H}` | `{0, top + banner, W, H - top - banner - bottom}` | true |

`watchHeight(screen, insets)` is `round((H - top) * WATCH_FRACTION)`. `RunScreen` uses it for its spacer, so the two layouts cannot drift.

Changed by `2026-10-18-control-circle-design.md`: the table above is history. The frame today has no `view` and no banner. `frameOf(presentation, screen)` gives the clip, and `pageRectOf(screen, insets)` gives one page rect `{0, top, W, H - top - bottom}` relative to the clip in every presentation. `watchHeight` is gone.

| Presentation | Clip | Opacity | Clip touches | Clip VoiceOver | Root modal | Dock |
|---|---|---|---|---|---|---|
| `hidden` transparent / offscreen | `{0,0,W,H}` / `{W,0,W,H}` | 0 / 1 | none | hidden | no | only while a hold resumes |
| `watch` | `{0,0,W,H}` | 1 | none | hidden | no | circle, plus a label for a notice |
| `take_over`, `paying` | `{0,0,W,H}`, `bg-background` | 1 | auto | reachable, hidden while the panel is open | yes | circle and label |

`HIDDEN_PLACEMENT` is one named constant. Today it is `'transparent'`. The layer stays in the window at opacity 0, with no touches and no accessibility. The device check runs a step with the view hidden. If WebKit does not run the step under an opacity 0 ancestor, the one-line fallback is `'offscreen'`. Then the opacity is 1, and the clip moves past the right edge of the window. The view stays in the window in both values. Hidden and Watch give the view the same size, so a step never meets a relayout while the agent can act (N22-D32).

### The browser layer (`AgentBrowserLayer.tsx`)

```tsx
export function AgentBrowserLayer(): ReactElement | null {
  const { agent } = useChatContext()
  const state = useAgentUiState()
  const store = useAgentUiStore()
  const dataStoreId = useUserDataStoreId(agent?.userId ?? null)
  const screen = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [bannerHeight, setBannerHeight] = useState(BANNER_ESTIMATE)
  useEffect(() => {
    if (dataStoreId !== null) store?.viewMounted()
  }, [store, dataStoreId])
  if (dataStoreId === null) return null
  const frame = frameOf(state === null ? HIDDEN_LAYER : layerOf(state), screen, insets, bannerHeight)
  return (
    <View pointerEvents={frame.touches ? 'box-none' : 'none'} accessibilityElementsHidden={!frame.accessible} importantForAccessibility={frame.accessible ? 'auto' : 'no-hide-descendants'} style={layerStyle(frame)}>
      <AgentBrowserView key={dataStoreId} dataStoreId={dataStoreId} style={viewStyle(frame)} />
      {frame.banner ? <TakeoverBanner onHeight={setBannerHeight} /> : null}
    </View>
  )
}
```

Rules that the layer keeps:

- One `AgentBrowserView`, always the first child, with the data store key of the current host (`production.ts:54-60`). The banner is a later sibling, so its mount never moves the view.
- No conditional render of the view while the user ID holds. No `display: 'none'`. No `zIndex` change.
- In Watch, the wrapper takes no touches (`box-none`) and the view takes them. A touch reaches the native recognizer and sets user mode (`AgentBrowserController.swift:53-56`). The model moves to the take-over frame on the mode event (row E3 or E5).
- `useUserDataStoreId` holds the data store effect of the current `AgentBrowserHost` (`production.ts:33-54`), with no change.
- The file exports the plain functions `layerStyle(frame)` and `viewStyle(frame)`, so the lab can use them. The file uses no `style={{`.

`TakeoverBanner` reads `bannerOf(state)` and renders a HeroUI `Surface` at the top under the safe area. Its `onHeight` prop is optional. For an owned ask it shows the card title, `BANNER_COPY` of the family, the notice, and one button per choice. For `paying` it shows `TAP_PAY`, `UPI_FALLBACK` (N22-D9) and the payment choices. For a free take-over it shows `BANNER_COPY.free` and "Resume agent" (`free_resume`). The banner is a plain view, not a sheet, so the page below it takes touches and the keyboard (context 6, constraint 30).

### The ask surface (`AgentAskSurface.tsx`)

`AgentUiProvider` renders it after its children. It reads `surfaceOf(state)`:

- `consent`: a full-screen plain overlay with the theme background. One `ScrollView` shows the `NoticeBlock[]` in order, with body text at 16 pt or more. The privacy link shows under the blocks. Two buttons of the same size and weight sit pinned at the bottom: "Not now" sends `consent_declined`, and "I agree" sends `consent_agreed` (08-R11, 08-R16).
- `ask`: one HeroUI `BottomSheet`, controlled by the model. `isOpen` is true while the surface is `ask`. `onOpenChange(false)` does nothing. `BottomSheet.Overlay` gets `isCloseOnPress={false}`, and `BottomSheet.Content` gets `enablePanDownToClose={false}`. A dismissal never answers and never rejects. The content is `ListingCard`, `HandoffCard` or `ReviewCard` by family. Each card renders only the `choicesOf` buttons. With `elsewhere`, the sheet shows `SHEET_COPY.elsewhere` and an "Open chat" button. The button calls `switchConversation(ask.chatId)` from `useChatContext()`, then `router.back()` when `state.route` is not null.

`ReviewCard` shows the lines (title, pack, seller, quantity, unit price, line total), fees, discount, coupon, total, address label, slot and `paymentFlagsOf`. It offers "I will pay" and "Do not buy" (N22-D8), or the recovered choices (N22-D22).

`ListingCard` shows "You chose" from `task.spec.identity` (verified) and "On the page" from `input.observed`, labeled as the agent report. `evidence` shows as secondary text.

`HandoffCard` shows the copy, the verified facts (`host`, the unit cap or the settings limit), and the `reason` as secondary text.

### The run screen (`RunScreen.tsx`)

`useFocusEffect` sends `route_focused` on focus and `route_blurred` on blur. The screen renders a spacer of `watchHeight(screen, insets)` at the top, then the status line from `STATUS_COPY`, `nowLine`, and `StepFeed`. A feed line shows a tick only when its outcome is `ok`. Any other outcome shows `ACTION_STATUS_COPY`. A "Take over" button sends `free_take_over` when `canTakeOver`. A "Back to chat" button calls `router.back()`. With `agent === 'halted'`, the screen shows `RUN_COPY.halted` (context 3.10). The file exports `StepFeed` for the lab.

### The provider (`AgentUiProvider.tsx`)

```tsx
export function AgentUiProvider({ store, children }: { readonly store: AgentUiStore | null; readonly children: ReactNode }): ReactElement {
  throw new Error('not implemented')
}

export function ChatAgentUi({ children }: { readonly children: ReactNode }): ReactElement {
  throw new Error('not implemented')
}

export function useAgentUiState(): AgentUiState | null {
  throw new Error('not implemented')
}

export function useAgentUiDispatch(): (action: UiAction) => void {
  throw new Error('not implemented')
}

export function useAgentUiStore(): AgentUiStore | null {
  throw new Error('not implemented')
}
```

`ChatAgentUi`:

```
{ agent, chats, activeChatId } = useChatContext()
store = useMemo(agent === null ? null : agentUiFor({ agent, native: AgentBrowserModule, consent: consentStoreOf(SecureStore),
        debug: __DEV__, now: Date.now, openRun: id => router.push({ pathname: '/task/[id]', params: { id } }),
        log: (event, fields) => console.info(event, fields) }), [agent])
useEffect(store?.setChats([...chats.keys()], activeChatId), [store, chats, activeChatId])
useEffect(cleanup: if agent?.phase() === 'stopped' then store?.dispose(), [store, agent])
<AgentUiProvider store={store}>{children}</AgentUiProvider>
```

`useAgentUiState` uses `useSyncExternalStore(store.subscribe, store.getState)`. The state object changes identity only when a reduction changes it. With `agent === null` (proxied transport, or signed out), the store is null, `StartCard` shows `unavailable`, and no port attaches.

### The effect runner order rules

1. The effects of one batch run in the order that the reducer emits them. The runner awaits each one.
2. Batches run side by side. A 30 s `start` never blocks an `answer`.
3. Normalization puts a hand-back `resume` first in its batch. So an answer that ends user mode leaves only after the mode reply.
4. The model, not the runner, holds the Start order (N22-R29, N22-R32). `save_consent` is a batch of its own, and the store sends `consent_saved { ok }` when the write ends. A `start` effect leaves only after a stored grant and when the control mode is `agent` with no mode call in flight, so in its own batch after a resume reply of mode `agent`.
5. The model allows one mode call at a time. Each mode effect gets exactly one `mode_replied`, because `modeReplyOf` resolves once and never rejects.
6. An `answer` effect settles the waiters at once and removes them, with their abort listeners. A second `answer` for the same key finds no waiter and does nothing. A waiter of another tool rejects and logs `agent_ui.answer_wrong_tool` (N22-R31).
7. A failed `save_consent` logs `agent_ui.consent_save_failed` and sends `consent_saved { ok: false }`. The grant stays `absent`, and no `start` follows (N22-R32). `consentStoreOf().save` throws when the user ID has no consent key.
8. A thrown effect logs `agent_ui.effect_failed` and the batch goes on.
9. Each apply runs the effects first, then notifies the listeners when the state changed. A listener error is caught and logged as `agent_ui.listener_failed`. If `chatsToRead` grew, the store reads the snapshot. A rejected `start()` settles as `unavailable not_ready`, and a rejected `cancelStart()` as `unavailable`. When the agent phase is `stopped`, the store disposes itself and drops the event (N22-R31, N22-R33).

## Copy

Fixed copy only (D35). The model `reason` shows under "The agent says:" as secondary text. `{name}` marks a value that `fill` puts in. Amounts show as ₹ with Indian digit grouping.

### `HANDOFF_COPY`

| Kind | Title | Body |
|---|---|---|
| `login` | Log in to the store | The store asks you to log in. Tap Take over and log in on the page. The agent cannot see what you type. |
| `otp` | Enter the code | The store sent you a one-time code. Tap Take over and type it on the page. The agent cannot see what you type. |
| `captcha` | Solve the check | The store shows a check for people. Tap Take over and solve it. The agent never solves one. |
| `location` | Set the delivery location | The store asks where to deliver. Tap Take over and pick your address or type your pincode. |
| `identity_check` | The store asks who acts | The page asks if a person or an agent acts. The agent was in control. Tap Take over to answer it yourself. |
| `cart_cta` | Tap the cart button | The cart button says that it places the order, but it opens checkout. Tap Take over and tap it yourself. |
| `stuck` | Tap one control | A control on the page does not respond to the agent. Tap Take over and tap it yourself. |
| `address` | Use this address? | The agent wants to choose or type a delivery address. Check the address on the page. |
| `approval` | The agent needs your approval | Read the details and choose. |
| `outside_host` | Open another website? | The page leads to {host}. Allow the agent to work on {host} for this task? |

### `APPROVAL_COPY`

| Approval | Title | Body |
|---|---|---|
| `unit_price_over_cap` | The price is above your limit | The unit price is above ₹{max_unit_price_inr}. |
| `total_over_cap` | The total is above your limit | The total is above ₹{max_total_inr}. |
| `unexpected_cart_line` | The cart has an extra item | The cart has an item that you did not ask for. |
| `substitute` | The store offers a substitute | The store offers another item, pack or seller. |
| `coupon_side_effect` | The coupon changes your order | The coupon adds items or starts a subscription. |
| `commit_method_selected` | A payment method is already selected | Checkout has COD, a wallet, a saved card or UPI Reserve Pay selected. The agent does not tap Continue. Tap Take over to change the method or to tap Continue yourself. Then tap Resume. |

### `VERDICT_COPY`

| Verdict | Title | Body |
|---|---|---|
| `different_pack` | The pack is different | The listing shows another pack size. |
| `different_product` | This can be another product | The listing does not match the product that you chose. |
| `unsure` | The agent is not sure | The agent cannot confirm that this listing is your product. |

### `CHOICE_LABEL`

| Choice | Label |
|---|---|
| `accept` | Use this listing |
| `reject` | Find another listing |
| `end` | End task |
| `take_over` | Take over |
| `resume` | Resume |
| `cannot` | I cannot do this |
| `approve` | Approve |
| `decline` | Decline |
| `pay` | I will pay |
| `give_back` | Give control back |
| `do_not_buy` | Do not buy |
| `paid` | I paid |
| `not_paid` | I did not pay |

### Banner, payment and notices

| Key | Text |
|---|---|
| `BANNER_COPY.resolve` | You are in control. The agent cannot see the page. Tap Resume when you finish. |
| `BANNER_COPY.commit` | You are in control. Change the payment method or tap Continue on the page. Then tap Resume. |
| `BANNER_COPY.payment` | You are in control. Pay on the page. |
| `BANNER_COPY.free` | You are in control. The agent waits. |
| Free resume button | Resume agent |
| `TAP_PAY` | Tap Pay on the page. Kyaloon never pays for you. |
| `UPI_FALLBACK` | If no UPI app opens, choose the QR code or UPI ID option on the page. |
| `NOTICE_COPY.browser_not_ready` | The browser is not ready. Try again. |
| `RECOVERED_COPY.payment` | The app restarted during payment. Did you pay? |
| `RECOVERED_COPY` (every other family) | The app restarted while this was open. Check the page, then answer again. |

### `PAYMENT_FLAG_COPY` and the review card

| Key | Text |
|---|---|
| `total_over_limit` | The total is above your limit of ₹{max_total_inr}. |
| `unit_over_cap` | A unit price is above ₹{max_unit_price_inr}. |
| `quantity_differs` | The quantity is not {quantity}. |
| `total_differs_from_lines` | The total does not match the lines, fees and discount. Check the total on the page. |
| Review caption | The agent read these values from the page. |
| Row labels | Fees · Discount · Coupon · Total · Address · Delivery slot |

### `SHEET_COPY`

| Key | Text |
|---|---|
| `agentSays` | The agent says: |
| `youChose` | You chose |
| `onPage` | On the page (the agent read this) |
| `website` | Website: {host} |
| `unitLimit` | Unit price limit: ₹{max_unit_price_inr} |
| `totalLimit` | Total limit: ₹{max_total_inr} |
| `elsewhere` | Another chat needs you. |
| `openChat` | Open chat |

### `START_CARD_COPY` and `startFailureCopy`

| Key | Text |
|---|---|
| `title` | Buy with the agent |
| `product`, `pack`, `store`, `price`, `quantity`, `unitLimit`, `totalLimit` | Product · Pack · Store · Price · Quantity · Unit price limit · Total limit |
| `estimate` | (estimate) |
| `deadline` | This request closes at {time}. |
| `start`, `cancel` | Start · Cancel |
| `starting` | Starting |
| `cancelling` | Cancelling |
| `consent` | Read the notice to continue. |
| `waiting` | The app waits for the order details. |
| `started` | The agent works in the store. |
| `watch` | Watch |
| `cancelled` | You cancelled this order. |
| `gone` | This order request is closed. |
| `noAgent` | The buying agent is not available on this connection. |
| `halted` | The agent stopped. Restart the app to continue. |

| Failure | Text |
|---|---|
| `refused` (any code) | The store could not start this purchase. Try again. |
| `unavailable` `not_ready` | The phone is not connected. Try again. |
| `unavailable` `no_open_start` | This order request is closed. |
| `unavailable` `stopped` | The agent stopped. Restart the app to continue. |
| `cancel_failed` | The cancel did not go through. Try again. |
| `consent_unavailable` | The agent is not ready yet. |

### `STATUS_COPY`, `ACTION_STATUS_COPY`, `RUN_COPY` and `COMPOSER_LOCK_COPY`

| Status | Text |
|---|---|
| `created` | The order waits for you to start it. |
| `running` | The agent works in the store. |
| `needs_user` | The agent needs you. |
| `at_payment` | Ready to pay. |
| `user_paying` | You pay on the page. |
| `awaiting_confirmation` | Check your order in the store app. Kyaloon does not track orders yet. |
| `ordered` | Order placed. |
| `abandoned` | The purchase ended. |
| `aborted` | The purchase stopped. |
| `expired` | The purchase timed out. |
| `failed` | The agent could not finish this purchase. |

| Action status | Text |
|---|---|
| `ok` | Done |
| `no_effect` | The page did not change. |
| `refused_user_control` | Waited while you were in control. |
| `not_run` | Not done. |
| `commit_blocked` | Stopped before a checkout button. |
| `scope_blocked` | Stopped at a page outside the store. |
| `timeout` | Timed out. |
| `outcome_unknown` | Not sure if this happened. |
| `aborted` | Stopped. |

| Key | Text |
|---|---|
| `RUN_COPY.working` | Working in the store |
| `RUN_COPY.takeOver` | Take over |
| `RUN_COPY.back` | Back to chat |
| `RUN_COPY.halted` | The agent stopped. Restart the app to continue. |
| `RUN_COPY.noTask` | No task in this chat. |
| `COMPOSER_LOCK_COPY.start_open` | Start or cancel the order above. |
| `COMPOSER_LOCK_COPY.shopping` | The agent works in the store. Wait until it stops. |

### `CONSENT_COPY`

| Key | Text |
|---|---|
| `agree` | I agree |
| `notNow` | Not now |
| `privacy` | Read our privacy policy |
| `marker` | `OWNER_VALUE_MARKER` shows in place of a missing owner value, in Debug builds only. |

The notice body is the `noticeBlocks` data in the section "Type sketch: `consent-notice.ts`". Do not restyle it.

## Safety invariants

Each item names the type or the test that enforces it.

1. Every control request gets exactly one answer, or no answer after an abort. Enforced by: the model removes the ask before it emits `answer` (rows A10 and M7), and the `answer` effect deletes the waiters. Tests: the property "one answer per key" and the store test "no request waits".
2. Every answer passes `validateControlResult` (C:3244). Enforced by: the `FamilyOutcomes` and `ANSWER_TABLE` types. Test: the M1 contract loop runs every kind, approval, verdict and choice through the contract.
3. `resolved` goes out only after the `resume()` call of that ask replies mode `agent` itself, with no touch after it. An echo event never stands in for the reply (N22-D7, N22-R24). A touch after the resume is an event with a generation above the generation of the reply (N22-R78). Enforced by: `AnswerRule<'resolved'>` with `before: 'resume_required'`, and rows A9, M2, M7 and M8. Tests: the resolved property, the A9 model test and the store test of `no_view` on resume.
4. No `approved` for `commit_method_selected` (N22-D5). Enforced by: `FamilyOutcomes['commit']` has no `approved`. Tests: the D5 property and the store test of the commit card.
5. No `confirmation_seen` and no `cancelled` from the payment card (N22-D8). Enforced by: `FamilyOutcomes['payment']`. Test: an `expectTypeOf` check.
6. An abort rejects the port promise and sends nothing (N22-D16). Enforced by: the abort listener of the store, and the client maps the rejection to `ABORTED`. Test: the store test "abort rejects".
7. A dismissal, a minimise or a tuck never answers and never rejects. An open ask stays visible until a button answers it: as the sheet, as the dock label on the page, or as the return bar in chat. Enforced by: the sheet has no dismiss path (`isCloseOnPress={false}`, `enablePanDownToClose={false}`, and `onOpenChange` ignores a close). The store rejects only on an abort. `surfaceOf` hides a minimised ask only while the dock or the return bar can carry it (PS-R5). Tests: the property "no switch event answers, removes or moves an ask" and the property "every ask in front of the queue stays visible" (`agent-ui-model.test.ts`). Changed on 2026-10-20 by `2026-10-20-page-switch-design.md`.
8. No `start()` before a stored grant of the current notice (08-R3). Enforced by: the Start pass is the only source of `start`, and it sends only Starts in wait `mode`, which only rows S5 (grant `granted`) and S19 (`consent_saved ok`) make (N22-R32). Tests: the start property over random sequences, the A1 model tests and the store test of a failed write.
9. A Release build with a null owner value never starts (N22-D21). Enforced by: row S3 and `noticeReady`. Test: the store test with `debug: false`.
10. `max_total_inr` never goes above `spec.caps.max_total_inr` (N22-D10). Enforced by: `startRequestOf` in paise, and `startsSent` rebuilds each waiting Start from its current open Start at send time (`ae938cb`, N22-R63). Test: the model test of the clamp, the example test of a lowered cap, and the cap property.
11. No UI code sends page data while the user holds control (D51). Enforced by: the UI reads no page content (it reads only the device-only booleans and presence facts of `readChore`, and nothing from that read leaves the phone, N22-D56), `resolved` waits for mode `agent`, and the hand-back puts `resume` first. Test: the store test that the `resolved` page is not withheld.
12. One native mode call at a time (N22-D28). Enforced by: `modeCall` and `modeSeq`. Test: a property over random event sequences.
13. The view never unmounts while a user stays signed in, and never moves in the view tree. Enforced by: the layer structure, and `frameOf` changes only styles. Test: the page rect does not depend on the presentation (`agent-ui-layer.test.ts`, CC-D1), and every clip covers the full window from the top (`agent-ui-model.test.ts`).
14. Only a native control answers (D35). Enforced by: the views render only `choicesOf`, row A7 checks it again, and the `reason` is secondary text.
15. In Watch the page takes no touch and is hidden from accessibility. A take-over starts only from a user action that calls native `takeOver()` (N22-R34). A touch in a user frame still reaches the recognizer, and rows E3 and E5 still mirror it. Enforced by: `frameOf`. Tests: the frame test of touches and accessibility, and the store test with `touchPage`.
16. `user_ms` stays in 0 to 86,400,000 (N22-D38). Enforced by: the clamp in `answerOf`. Test: a property with a clock that goes back.
17. `host_approved` shows only for `outside_host` with `approved`, and it equals `input.host`. Enforced by: `answerOf`. Test: the M1 contract loop.
18. Page touches are off while a resume is in flight (N22-D23). Enforced by: `presentationOf` drops the user frame while any resume is in flight (N22-R8, N22-R59). Test: the frame property.
19. The UI never sends `abort` (context 6, constraint 18). Enforced by: the store has no path to a frame. It calls only `AgentControls` and the port.

## Tradeoffs accepted

- We accept a model copy of each task snapshot in exchange for pure transitions. The client stays the source of truth. The copy has one writer, the `snapshot` event, and the store reads it again on every client notify.
- We accept a layer that always sits above the navigator, hidden at opacity 0, in exchange for no native reorder of the web view.
- We accept one native round trip before the take-over frame shows, in exchange for a view that changes size only in user mode.
- We accept one module-level `WeakMap` in `agentUiFor`, in exchange for one port per agent across a provider remount.
- We accept one ask at a time, in arrival order, in exchange for one surface with one owner.
- We accept a step feed that a relaunch empties, in exchange for no new storage.
- We accept a consent overlay in place of an Expo Router route, in exchange for one owner of "the notice is open".
- We accept the store as a layer between the client and the views. It is not a pass-through. It owns the waiters, the abort rule, the effect order and the subscriptions.
- We accept that a Release build cannot start a task until the owner gives `PROVIDER_RETENTION` and the privacy URL (N22-D21).
- We accept "The app waits for the order details." on an old Start card that has no decoded result and no task snapshot. An expired Start has no stored result, because the Worker drops server outcomes from history (`kyaloonAI:src/wire/public-content.ts:121`).
- We accept a sheet over any screen for an ask of another chat, with the G10 line. In exchange, the ask path has no router step.
- We accept that Watch shows the top 55 % of a full-height page. A highlight box below the clip line is not visible in Watch.

## Alternatives considered

- **Candidate 2, "routes are the state".** A dedupe rule in its presenter dropped a real ask (judge C2-1). A swipe could hide an ask until it expired (C2-2).
- **Candidate 3, "the chat is the surface".** Its split Watch changes the page height while the agent acts. Its chat reducer gains buying logic with three owners.
- **State per component.** Each card keeps its own answer state. Every card then owns the abort rule, the mode call order and the hand-back. Rejected on split ownership.
- **A `zIndex` switch between "below the navigator" and "above it".** Fabric applies a `zIndex` change as a native reorder. Rejected on web view integrity.
- **Consent as a modal route.** It adds a second owner of "the notice is open" and a swipe to map. The overlay can move into a route when Settings arrives.
- **A state library.** It adds a package (N22-D3) and hides nothing that a reducer and `useSyncExternalStore` do not.
- **Mode events alone, with no `takeOver()`.** "I will pay" would need a touch on a page that the review card covers. D6 asks for the call.

## Open questions for the owner

1. What is `PROVIDER_RETENTION`? The notice cannot ship with a placeholder.
2. What is the privacy policy URL for "Read our privacy policy"? No source gives it (node 08 Q17).
3. The 1.0 text names "Settings → Your details" and "Settings → Privacy". The alpha has no Settings and no withdrawal. Ship the 1.0 text as it is, or change the text first? A text change gives a new hash.
4. Who cuts the release 5 contract mirror for the app before the first staging run (context 7.1, gap 1)?
5. Which node builds the server consent record (`agent_consents`, `/api/consents`) and the proxy gate (08-R4, R5, R17 to R20)?
6. Highlight Pay stays out of the alpha (N22-D8). Is a native highlight by rect wanted later?
7. Mini mode stays out. Watch shows only on the run route. Confirm.
8. Should "End task" also show on the review card? N22-D8 lists only "Do not buy". Both end the task `abandoned`.
9. Should the run screen also show the live activity label from `entry.agentSteps` while a step runs? This design shows `nowLine` and keeps one source.
10. Is the composer copy of N22-D51 right?

## Device-check items

The parent runs these on the simulator with the lab (plan task P2). Each item ends VERIFIED, NOT VERIFIED or INCONCLUSIVE.

1. **WebKit under an opacity 0 ancestor.** Put the lab view in the hidden frame (`HIDDEN_PLACEMENT = 'transparent'`) and run `step`. The Worker log must show `ok` results. If not, set `HIDDEN_PLACEMENT = 'offscreen'`, rebuild, and run the step again. Record the value that works.
2. **The Watch clip.** Put the lab view in the Watch frame. Check that the page shows its top 55 %, and that a touch on the page enters user mode. A highlight box below the clip line stays out of view. The lab step does not click, so the highlight part stays INCONCLUSIVE until the first staging run (node 28).
3. **The banner over a page with a sticky header.** In the take-over frame, the page starts below the banner. Check that the banner covers no page control.
4. **Each sheet and card.** Check every handoff kind, every approval kind and every listing verdict. Check the review card with flags, the consent overlay with the Debug marker, and the recovered payment card.
5. **Focus from a hidden page.** A store page can focus an input on load, for example a phone number field. The hidden view must not raise the keyboard over the chat. The lab page has no input, so this item stays INCONCLUSIVE until the first staging run (node 28).

## Implementation reconciliation

Each row is a deviation that an owner made and the parent accepted after a check of the code and the gates. The shared contract of this document still holds, except where a row says it changes.

| ID | Owner | Change | Why the design still holds | Acceptance |
|---|---|---|---|---|
| N22-R1 | K | `failModeNext` in the fake native applies to `modeFor(p).getMode()` too. `forProcess(p).getMode()` keeps the old `failNext` rule. | Node 21 tests keep their fake. The node 22 store reads the mode through `modeFor`. | Parent, K merge `b47aa66` |
| N22-R2 | K | A `takeOver` or `resume` call logs its op even when it gets `no_view` or never settles. | The call reached native code. The log shows what the store asked, not what changed. | Parent, `b47aa66` |
| N22-R3 | K | `consentStoreOf().load` does not catch a SecureStore error. | Owner S decides how a load error maps to `ConsentGrant` (absent, not granted). | Parent, handed to S |
| N22-R4 | M | `OpenAsk` is a mapped type over `AskOf<F>`, and `answerOf` is generic over the family. | The same five members and the same caller arguments. The form removes a cast. | Parent, M merge `84d5781` |
| N22-R5 | M | New exports: `AskOf`, `openAskOf`, `REVIEW_COPY`, `ReviewKey`, `RESUME_AGENT`. `CONSENT_COPY` has no `marker` key. | The spec named these strings without a table key. `noticeBlocks` already inserts the owner marker. | Parent, `84d5781` |
| N22-R6 | M | `askKey` and `startKey` encode the chat ID with `encodeURIComponent`. | A tool use ID can hold a colon. A UUID chat ID gives the same text as before. | Parent, `84d5781` |
| N22-R7 | M | A `start_tapped` for a card that is not the open Start of its chat changes nothing. Row S7 finds the request by a scan for the Start key. | The model never parses a key. | Parent, `84d5781` |
| N22-R8 | M | `presentationOf` and `layerOf` drop the user frame when any resume starts, not only a resume that the ask or the free take-over owns. | The frame property found a hand-back resume during a free take-over that kept the full-screen frame until the reply. This changes N22-D29 and the frame rows: every resume ends the user frame at once. | Parent, `84d5781`, M5 property |
| N22-R9 | M | A `mode_replied` with mode `agent` sends every `taken_over` or `paying` ask back to `asking` and sets `freeTakeOver` to false, as row E6 does for an event. | The frame property found a hand-back reply that left `freeTakeOver` true, so Take over stayed off. This adds the rule to the `mode_replied` rows. | Parent, `84d5781`, M5 property |
| N22-R10 | M | The mode-call property allows a mode effect in the same event as the reply that ends the previous call. | A `mode_replied` can start a hand-back resume. The two native calls never overlap. N22-D28 holds. | Parent, `84d5781` |
| N22-R11 | M | `initialState` sets `agent: 'running'`. | The store reads a snapshot when it starts. | Parent, `84d5781` |
| N22-R12 | M, note for V | Row M12 sets `freeNotice` after a failed free take-over, but `bannerOf` shows a notice only inside a free take-over frame. | Owner V shows the notice on the run screen. | Parent, handed to V |
| N22-R13 | fix | `ModeCall` gains `readonly event?: NativeMode`. Row E2 sets `mode = m` and `modeCall.event = m`. Row M2 judges the call by `modeCall.event` when it is set, else by the reply. Rows M3 to M17 read the judged reply. | Native `onModeChange` events are the authority: Swift fires one event on every change. A stale reply of an older call can no longer overwrite a newer touch. Found by owner S, measured with a rig test. | Parent, `1669962` |
| N22-R14 | fix | New row M17: when the call saw a `user` event and no ask or free take-over holds user mode after the owner rows, apply E3 to E5. | A touch during a mode call is a real take-over and must not be lost. | Parent, `1669962` |
| N22-R15 | fix | Row M15: a hand-back that ends with no mode event and a reply other than mode `agent` sets `mode = 'unknown'`. No new hand-back starts until a `mode_changed` event, a user action or a view mount. This replaces the last sentence of N22-D29. | A resume that replies `user` opened a new hand-back at once, forever, on microtasks only. A store test with a native that always replies `user` now counts one resume. | Parent, `bfbef1d` |
| N22-R16 | fix | Rows S5 and S7: the Start resumes before `start()` when the mode is `user` or `unknown` and no mode call is in flight. | After a failed hand-back the native view can still be in user mode, and the first `loadUrl` then returns a withheld page. | Parent, `7c94443` |
| N22-R17 | fix | Safety invariant 3 reads: `resolved` goes out only when the resume call of that ask ends with judged mode `agent`, that is an agent event during the call, else a reply of mode `agent`. | Follows from N22-R13. | Parent, `1669962` |
| N22-R18 | V | `agent-ui-view.ts` and its test are new files outside row V. They hold the money format, the card copy fill and the button roles as pure functions. | D13 asks for testable logic in plain `.ts` files. | Parent, merge `d9444c2` |
| N22-R19 | V | `AgentAskSurface` takes `state` and `dispatch` as props from a private host in the provider. | It avoids an import cycle between the provider and the surface. | Parent, `d9444c2` |
| N22-R20 | V | The layer puts `TakeoverBanner` in an absolute slot at the top inset, with `bg-background` in the take-over frame. The run screen shows Take over as disabled when `canTakeOver` is false. The run screen shows `freeNotice` (N22-R12). | Presentation choices inside the spec frame. | Parent, `d9444c2` |
| N22-R21 | V | The release-bundle check uses `grep -a -c -F` on the Hermes bundle. The plan's `grep -rl` prints nothing even for strings that are in the bundle. | A check that cannot fail proves nothing. The owner proved the new check with positive controls. | Parent, `d9444c2` |
| N22-R22 | parent | The layer styles use `ViewProps['style']`, not the exported `ViewStyle`. `src/expo-types.d.ts` always loads the Expo types. | `expo start` writes `expo-env.d.ts`, which widens `ViewStyle` with react-native-web values. CI had no such file, so it missed five type errors that every Metro user saw. The new file makes CI and Metro check the same types. | Parent, `9099b72` |
| N22-R23 | F2 | A mode event during a mode call goes only into `modeCall.event`. At the reply, only an event that goes against the target of the call is a newer action: `user` during a `resume`, `agent` during a `take_over`, any event during a read. The echo of the call is not a touch. This replaces N22-R13 and N22-R14 for `take_over` and `resume`. N22-R78 supersedes the target rule for a reply with a generation. The target rule stays for a reply with no generation. | Swift now reads the mode in the same main-thread block as the set (owner F1), so the reply is the result of the call. "I cannot do this", "End task" or "Do not buy" during a Take over call left a free take-over (review item 3, A2). | Pending review, `d217f0c` |
| N22-R24 | F2 | `resolved` needs the reply of mode `agent` of the resume call itself. An agent echo with a failed or `no_view` reply sends no answer, and the ask shows `browser_not_ready`. This replaces N22-R17. | With an atomic reply, an event no longer stands in for a failed reply (review item 4, A9). | Pending review, `d217f0c` |
| N22-R25 | F2 | `TAKES_USER_HOLD` names the families whose ask takes a hold that no ask owns: `resolve` and `commit`. A payment ask opens in `asking` also during a free take-over, and the review sheet shows over the take-over frame. Rows A3 and E4 are gone. The paying frame comes from the phase `paying`. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: "I will pay" shows only on the review card. The dock carries only `HeldChoice`. | The review card and its flags are the only check of the total before Pay (review item 7, A3). | Pending review, `2a902cf` |
| N22-R26 | F2 | `choicesOf` always gives the full list, with the starred choice in its slot. `canChoose(state, ask, choice)` is the one tap rule. The ask surface and the ask banner carry `pending` and `enabled`. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md` (CC-R15, CC-R16): the control panel follows the same rule. While a chore watch exists, Keep control keeps its footer slot and turns off when it cannot act, and one body row of fixed height holds the hand-back line. A change of the panel buttons or of its body line count keeps every panel button off for 300 ms. | A removed starred choice moved the next button under the finger, so a second tap sent "Do not buy" or "End task" (review item 2, B1). | Pending review, `d471e35` |
| N22-R27 | F2 | An abort of an ask that holds user mode keeps the frame with a stopped hold `{ kind: 'stopped', chatId }`. The free banner has `stopped: true`. `free_resume` on a stopped hold drops the hold, and normalization hands back only while the agent runs. `BANNER_COPY.stopped` and `CLOSE_PAGE` give the copy. This changes N22-D29 for an abort. | A client halt or a final task during payment took the merchant page away (review item 6, A4). | Pending review, `691f7e2` |
| N22-R28 | F2 | One field `control` replaces `mode` and `freeTakeOver`: `{ mode: 'agent' } \| { mode: 'unknown' } \| { mode: 'user'; hold: UserHold \| null }`. `withControl` is its only writer and sends every held ask back to `asking` when the mode leaves `user`. A failed hand-back goes to `unknown` unless a touch came after it, or an echo taught `agent`. One holder rule `holdsUser` serves the reducer and normalization. | A failed hand-back kept `freeTakeOver` with mode `unknown`, so Take over stayed off for the session (review item 5, A5). | Pending review, `72b654f` |
| N22-R29 | F2 | A Start goes into phase `starting` with wait `consent`, `mode` or `worker`. After each event, the Start pass ends every waiting Start whose open Start is gone (`unavailable no_open_start`). Then it sends every waiting Start when the control mode is `agent` and no mode call runs, else it opens one resume owned by `{ kind: 'start', key }`. A Start resume with a judged reply other than mode `agent` sets `unavailable not_ready`. This replaces N22-R16. | The Start ignored the result of its own resume, and skipped the resume during an in-flight call (review item 9, C2 and A10). | Pending review, `234e9af`, `85efa09` |
| N22-R30 | F2 | `start_settled started` ends phase `starting` as `done started`, and phase `cancelling` or `idle` as `done cancel_late`. Both emit `open_run`. `start_settled` carries `chatId`, so `chatOfStart` is gone. The closed Start card has `cancelLate`, and `START_CARD_COPY.cancelLate` gives the line. | A Cancel that lost the race to the grant showed "This order request is closed." while the agent shopped (review item 8, A6). | Pending review, `72adcfa` |
| N22-R31 | F2 | The store rejects a waiter of another tool and logs `agent_ui.answer_wrong_tool`. It removes the abort listener when it settles, runs the effects before the listeners, catches each listener error, and calls the listeners only when the state changed. A rejected `start()` or `cancelStart()` settles as `unavailable`. This changes N22-D16. | A wrong-tool waiter never settled, and a listener error dropped effects or rejected a port promise with no abort (review item 13, A11 and C10). | Pending review, `65c7d45` |
| N22-R32 | F2 | The consent write is an event: `save_consent`, then `consent_saved { ok }`. The grant becomes `granted` only on `ok`, and only then the waiting Start moves to wait `mode`. A failed write keeps the grant `absent` and sets the failure `consent_save_failed`. `consentStoreOf().save` throws when the user ID has no consent key. This removes the contradiction between effect rule 7 and safety invariant 8. | A failed keychain write still started the task (review item 1, A1 and C1). | Pending review, `17ac970` |
| N22-R33 | F2 | The store disposes itself when the agent phase is `stopped`, at the next event it gets. | Disposal depended on `bind()` stopping the old agent first (review item 18, B9). | Pending review, `53d19f3` |
| N22-R34 | F2, note for the view owner | The Watch frame has `touches: false` and `accessible: false`. The free take-over starts from a user action (`free_take_over`, native `takeOver()`). Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: Watch takes no page touch. A free take-over starts from the Watch target or the panel. | The back swipe and the first touch landed on the page, and VoiceOver could act with no pause (review item 14, B4 and B5). The view owner adds the "Take over" control over the clip. | Pending review, `928e8ab` |
| N22-R35 | F2, note for the view owner | While the resume of a held ask runs, `bannerOf` returns that ask with `pending: true` and only its exits enabled. The frame still drops at once (N22-R8). Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: While a held ask resumes, the dock shows it with the exits on, on every route. Changed on 2026-10-20 by `2026-10-20-page-switch-design.md`: A tucked hold shows no frame on the chat route. The return bar leads back. The dock of a tucked hold stays hidden also while its own resume runs (PS-R1). | No control showed for up to 15 s, also when the model took the exits (review item 10, B2). The view owner renders the banner outside the layer. | Pending review, `ea18b69` |
| N22-R36 | F2 | One predicate per action serves the guard and the button: `canFreeTakeOver`, `canStart`, `canCancel`, `canFreeResume` and `canChoose`. A property ties each button to its action. | The enable rules lived twice (review item 21, C3, C6 and C7). | Pending review, `689426f` |
| N22-R37 | F2 | `perform` ends with a never check. `PaymentFlag` comes from the const list `PAYMENT_FLAGS`. The model test lists come from the contract enums and a weight table over every `AgentPhase`. | A new effect, flag, status or phase did not fail the build or the tests (review item 22, C5). | Pending review, `ff44b68` |
| N22-R38 | F2 | `HANDOFF_FAMILY` has no `approval` key, and `familyOf` is gone. The `exact` branch of `askCopyOf` stays for the view owner, because a narrowed listing type would make that comparison a type error. This changes N22-D39. | Dead rows for states that the contract forbids (review item 23, C11). | Pending review, `afa5821` |
| N22-R39 | F2, note for the view owner | `totalLimitOf(task)` is the settings limit, else the default limit clamped to the cap. `agentTargetOf(task)` is the target of the grant, else the first agent target. `startRequestOf` and `paymentFlagsOf` use them, so the limit flag also shows with null settings. This changes N22-D41. | The view derived the limit and the target with other rules (review item 24, C12). The view owner moves `startFactsOf` and `limitValues` to them. | Pending review, `f183323` |
| N22-R40 | F2 | The fake native has `echoOrder('before_reply' \| 'after_reply')`. With `after_reply`, the echo of `takeOver()` and `resume()` comes on the next `setImmediate`, and `held()` counts it. The reply is the mode that the call set, in both orders. The store mode suites run in both orders. The model property generators use two chats, the Start and consent events, every status and every phase. The simulated native in the frame properties is atomic. This changes N22-D54. | The fake always sent the echo first, and the generators had no Start or consent (review item 25, A8 and C15). | Pending review, `6b719d4`, `85efa09` |
| N22-R41 | F2 | The model is four modules: `agent-ui-state.ts` (types, tables, ask rules, shared reads), `agent-ui-select.ts`, `agent-ui-reduce.ts` and `agent-ui-frame.ts`. `agent-ui-model.ts` re-exports the same public names. A script checked that the 152 declarations moved with no change. | The model file held five concerns in more than 1000 lines (review item 26, A7 and C14). | Pending review, `181830d` |
| N22-R42 | F2 | `agent-ui-view.test.ts` gets the new required `Banner` fields in its three banner literals (`pending`, `enabled`, `stopped`). No assertion changes. | The type check must pass at every commit, and the view owner works after F2. | Pending review, `d471e35`, `691f7e2` |
| N22-R43 | F3 | The ask card read `useChatContext()` inside the HeroUI portal, which renders outside `ChatProvider`, so the first ask sheet threw. `AgentUiProvider` now takes a required `openChat` prop, and `AgentAskSurface` takes `surface`, `onOpenChat` and `dispatch`. | A crash on the first sheet. Found by F3 from the portal source. The device check showed every sheet. | Parent, F3 merge `118f742` |
| N22-R44 | F3 | Call site 1 renders `ChatBrowserLayer`, which reads the user ID from the chat context and passes it to `AgentBrowserLayer` as a prop. The lab mounts the real layer, and a Route button sends `route_focused` or `route_blurred`. | Review item 16: the device check now runs the real layer. | Parent, `118f742`, device check |
| N22-R45 | F3 | The banner renders inside the layer root, outside the clip. The root is `accessibilityViewIsModal` in a take-over, so a sibling banner would hide Resume from VoiceOver. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: The dock renders inside the modal layer root, after the clip. | Review items 10 and 14 hold. The banner is not a sibling of the whole layer. | Parent, `118f742` |
| N22-R46 | F3 | `layerProps(frame)` and `watchPadOf` live in `agent-ui-layer.ts` with node tests. In Watch a `Pressable` labelled "Take over" covers the clip and leaves a 20 pt left gutter. | Review items 14 and 15. | Parent, `118f742` |
| N22-R47 | F3 | The listing ask verdict type is `Exclude<ListingVerdict, 'exact'>`, and the `exact` copy branch is gone. | Review item 23. An `exact` listing never opens an ask. | Parent, `118f742` |
| N22-R48 | F3 | `useAgentUiSelector(select, isEqual)` and `sameData` keep `ChatScreen` and the Start card from rendering again on a token or a step of another chat. | Review item 17. | Parent, `118f742` |
| N22-R49 | F3 | The lab Worker reads `LAB_PORT`, and the lab reads a `port` query parameter. The default stays 8787. | A device check can run while another Worker holds 8787. | Parent, `118f742` |
| N22-R50 | parent | `HIDDEN_PLACEMENT` stays `'transparent'`. On the device, steps in the hidden frame return `ok`, and the page scrolls. | Device-check item 1, on the stand-in in the spike and on the real layer in P2. | `docs/superpowers/trails/2026-10-16-node-22/sim/simulator-run.md` |
| N22-R51 | parent | Open defect: the first tap on a freshly shown ask sheet sometimes does nothing. Seen once on the recovered payment card after a relaunch. No wrong answer goes out. | Not traced. A follow-up investigates it on the device. | `sim/simulator-run.md`, `sim/worker-run2.log` |
| N22-R52 | G | The Start pass keeps every waiting Start while `holdsUser` is true. A Start resume opens only from control `unknown`. The hand-back that ends the hold replies `agent`, and the Start goes out in that reduce. This changes rows S5 and S19 and N22-R29. | Round-2 finding A2-1: a Start that waited during the failed resume of a held login ask took the page from the user, and the ask got no answer. A property checks that no Start resume opens while the user holds the page. | Pending review, `6d89736` |
| N22-R53 | G | A free hold names its chat: `{ kind: 'free', chatId }`. The free and ask mode owners carry the chat of their call. A normalization step runs before the hand-back: it turns a free hold into `{ kind: 'stopped', chatId }` when the agent leaves `running` or the chat of the hold stops being watched. A `user` reply for a removed ask while the agent does not run makes a stopped hold for the chat of the ask. `holdsUser` is "a held ask or any hold", and `presentationOf` shows a take-over frame for any hold. One rule holds: the page stays with the user until Close. This changes N22-R27 and the normalization rule. | Round-2 findings A2-2 and A2-3: a client halt hid a free hold with no Close, a final task handed it back at once, and an aborted "I will pay" whose reply came after a halt left a hidden page in user mode. | Pending review, `bab6bd5`, `8ce8f1f` |
| N22-R54 | G | The browser layer has no touch target in Watch. There, the run screen spacer is a `Pressable` that sends `free_take_over` when Take over is on. The spacer is inside the stack screen, and it is not an accessibility element, so VoiceOver keeps one "Take over" button. The lab has the same target under its top panel. `watchPadOf` and `WATCH_GUTTER` are gone. This replaces the pad of N22-R46. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: The full-screen Watch target is in the stack screen. Above the navigator, only the circle, the label and an open panel take touches. Watch has no scrim. Changed on 2026-10-18 by CC-R24: an open panel gets a scrim in every presentation but Watch, also on the chat route while a held ask resumes. | Round-2 finding B2-1: on iOS 26 and later the back swipe starts anywhere in the screen. The pad sat above the navigator, took the swipe and started a take-over. Two source guards hold the rule. The swipe needs the device check. | Pending review, `62ae0e5`, device check open |
| N22-R55 | G | The ask `Banner` has `handingBack`, which is true for the ask of the running resume. `bannerTextOf` then shows the card title and one line, `BANNER_COPY.handingBack` ("The page goes back to the agent."), with no notice. The exits stay on. This adds to N22-R35. | Round-2 finding B2-2: during the hand-back the banner said "You are in control" and "Pay on the page" while no page showed. | Pending review, `3e70d2f` |
| N22-R56 | G | The ask sheet keeps a `SheetState` from the pure `sheetOf`. A card that replaces a card of another ask in the open sheet is inert for `SWAP_INERT_MS` (300 ms). Then `sheetSettled` makes it live. A sheet that opens from closed is live at once. The card has the ask key as its React key. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: Add: a new dock label slot and a new panel are inert for 300 ms. | Round-2 finding B2-5: the sheet swapped the card in place, so a second tap on the same slot answered the next ask. | Pending review, `b46fd8a` |
| N22-R57 | G | Row M11: the free take-over reply uses `takenOver`, the holder rule of rows A2, E3 and E5. A `resolve` or `commit` ask that opened during the call takes the hold at the reply. | Round-2 finding A2-4: such an ask stayed in `asking` under a take-over frame. | Pending review, `072a089` |
| N22-R58 | G | The fake native keeps one queue of pending mode events. A mode call first sends every pending event in order, so an echo never crosses the reply of a later call. `touchAfterReply()` sends a touch event after the reply and the echo of the next call that sets a mode. `held()` counts the queue. The A2 store test asserts the control trace. This changes N22-R40. | Round-2 finding A2-5: with `after_reply`, the echo of an earlier call came after the reply of a later call and made a phantom free hold. The old test checked only the end state. | Pending review, `391f1ac` |
| N22-R59 | G | `choicesOf(ask)` takes no state. `canChoose` lives in `agent-ui-select.ts` with the other action predicates. `LayerInput`, `layerOf` and `resuming` are gone, and `frameOf` takes the `Presentation`. `LayerFrame` has one `full` flag in place of `touches`, `accessible` and `banner`. The barrel exports only the names that other files import, and the store does not export `isAnswerFor`. `presentationOf` now enforces safety invariant 18, because it drops the user frame when a resume starts. A property checks that the frame is never full while a resume runs. This changes the `layerOf` line of the Selectors section and the frame table. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: The layer calls `frameOf(presentation, screen)` and `pageRectOf(screen, insets)`. | Round-2 findings A2-6 and B2-3: dead fields, and a test of inputs that the selectors cannot produce. | Pending review, `cf88242` |
| N22-R60 | G | `openAskOf` parses the handoff input into `HandoffAskInput`, in which kind `approval` always has `approval`. It returns the ask to open, or the answer to send at once: `auto_accepted` for a listing with verdict `exact` (row A1), and `declined` for a handoff of kind `approval` with no approval. `HANDOFF_COPY` has no `approval` key, and `handoffFamily` and `handoffCopy` have no fallback. This completes N22-R38 and N22-R47. | Round-2 finding B2-6 and the rest of item 23: the client boundary rejects that input, so the fallback family and copy were dead. The model never approves what it cannot name. | Pending review, `9e7311b` |
| N22-R61 | G | The lab `openLabChat` is a `useCallback` on `write`. The memoized ask surface host then renders only when its data changes, as in the app. | Round-2 finding B2-4: the lab rendered the full sheet again on each log line, so the device check ran an older render path than the app. | Pending review, `2df03f7` |
| N22-R62 | G | Debug-only traces for N22-R51. The store logs `agent_ui.choice` (`key`, `choice`, `accepted`, `at`) through `deps.log` for each `choose`. `agent-ui-trace.ts` logs `agent_ui.press_in` and `agent_ui.press` with `Date.now()` for each ask button in the sheet and the banner. The sheet passes the gorhom `onAnimate` and `onChange` (`agent_ui.sheet_animate`, `agent_ui.sheet_change`). Each trace sits behind `typeof __DEV__ !== 'undefined' && __DEV__`. | Round-2 item 11: neither reviewer could explain the first-tap defect from the code. The Release bundle has none of the five strings: `grep -a -c -F` on the iOS .hbc gives 0 for each, and 1 for three controls. The device run is open. | Pending review, `5a8bb83`, device run open |
| N22-R63 | parent | `startsSent` sends each waiting Start with `openStartRequest` of its current open Start at send time, not the request stored at the tap. A waiting Start whose open Start closed ends with `no_open_start`. Invariant 10 now names this rule. | The cap property failed on seeds 3 and 455730518: a snapshot lowered the task cap while a Start waited for a resume, and the stored request carried the old cap. | `ae938cb`, example test, the cap property (round 3) |
| N22-R64 | lead | The five comment-lint describe blocks that parse Swift or spawn the CLI get a 30 s cap. A new workflow `app-tests` runs the typecheck, every test file and both comment linters on every pull request and on `main`. | Round-3 findings C3-1 and C3-2: CI ran only `src/agent`, so no node 22 test ran in CI, and the Swift parse tests failed under load (each parse starts a worker and compiles the wasm grammar). | `dfcb7f3`, CI green on PR #27 |
| N22-R65 | fix3-model | One holder of the page. Row A2 moves a hold to a new ask only while no mode call is in flight. A choice that needs a mode call acts only while no mode call is in flight and no other ask is held (`canChoose`, `anotherHeld`). A take-over reply `user` for an ask while another ask is held sends that ask back to `asking`. `answered` ends a `free` hold and keeps a `stopped` hold, so a stopped hold ends only on Close. Properties: no state has two held asks or a held ask with a non-null `control.hold` (P1), and a stopped hold ends only by `free_resume` or a native mode out of `user` (R53). This changes rows A2, A7, A10, M5 and N22-R53. | Round-3 findings A3-2 and C3-16: a login ask that opened during the "I will pay" call made two held asks, and an answer to any ask ended a stopped hold with no Close. | `324c513`, planted proof by the lead |
| N22-R66 | fix3-model | The late `user` reply for a removed ask makes a stopped hold unless the agent runs and the chat of the ask is watched, the same test as `pageKept`. | Round-3 finding A3-1: a final task aborts an ask while the agent still runs, so the old test (`agent !== 'running'`) handed the page back one tick after it would have kept it. | `631fc01` |
| N22-R67 | fix3-model | The store runs a `start` effect without a wait on the batch, and reads the phase of the key right before `start()`. It skips the call when the phase is not `starting` with wait `worker`. | Round-3 finding A3-3: two waiting Starts went out in one serial batch, so the second `start()` waited up to 30 s, and a Cancel in that window did not stop it. | `676f037` |
| N22-R68 | fix3-model | New tests: a property for the cap of a waiting Start (a random cap-lowering snapshot before the reply), example tests for a Start that waits during a free hold and a stopped hold, and a 30 s timeout on the C6 property. | Round-3 findings C3-5, C3-6 and C3-3: the cap property missed a revert of `ae938cb` in 20 of 20 runs, no test covered a free or stopped hold for the A2-1 rule, and the C6 property took 3 s under load. The new cap property fails the revert on 10 of 10 seeds. | `dcef236`, `68b9e72`, `cbc278d` |
| N22-R69 | fix3-model | The waiting Start phases (`wait: 'consent' | 'mode'`) carry `chatId` and `toolUseId` only. The request lives only in the phase that sends it (`wait: 'worker'`). `startsSent` folds the no-open-Start check, and the dead `null` branch is gone. | Round-3 finding C3-11: a waiting phase stored a request that nothing sent, and a later reader could send it and bring the cap defect back. | `ab4420a` |
| N22-R70 | fix3-model | `startsSent` opens a Start resume from control `unknown` (the text of N22-R52). `WATCH_FRACTION`, `HIDDEN_PLACEMENT`, `PAYMENT_FLAGS`, `HANDOFF_FAMILY` and `APPROVAL_FAMILY` lose their `export`. `BANNER_COPY` is `as const satisfies`. `openAskOf` is `askOrAnswerOf`. | Round-3 findings C3-12, C3-10, C3-13 and C3-14. | `355e224` |
| N22-R71 | lead | The frame property reads: when no native event is in flight, a full frame means native user mode and a model mode other than agent. A known glitch stays: a touch event that reaches the model after a Start resume started lets the user win for one step. The frame is full while the native is in agent mode, until the native agent event corrects it. The ask returns to `asking`, and the Start ends with `not_ready`. An example test pins this. A mode generation counter in the Swift reply and events would remove the ambiguity (follow-up for the node 12 module). N22-R78 removes the glitch: the example test shows no full frame while the native is in agent mode, and the frame property holds on every step. | The old property failed on seeds -178116748 and -172552992 before round 3. The model cannot tell a touch before the call from a touch after the reply, and N22-R20 chose the user. | `b4a0335` parent commit, example test |
| N22-R72 | fix3-views | The ask card body scrolls in a react-native `ScrollView`, and the choice buttons sit in a fixed footer below it. The sheet keeps dynamic sizing, `enableContentPanningGesture` is off, the content `maxHeight` is the screen minus the top inset minus 36, and `maxDynamicContentSize` is the screen minus the top inset minus 12. `askCardOf` splits a surface into body blocks and footer buttons. The lab has `listing tall` and `pay tall` seeds at the contract maximum (10 lines, 120-character titles, every optional field, all four flags). Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: Add: the panel body scrolls above a fixed footer. | Round-3 finding B3-1: a tall card pushed its buttons below the screen, and the sheet had no scroll and no dismiss path, so only the ask deadline ended the state. The gorhom scroll view writes its content height into the sheet under dynamic sizing and races the HeroUI layout, so the plain scroll view stays. | `c4a8c2f`, device check by the lead |
| N22-R73 | fix3-views | The swap settle time lives in the pure sheet state as `settleAt`. `sheetOf(sheet, surface, now)` sets it on a swap, `sheetCardOf(sheet, now)` gives the card with its `live` flag, and `sheetWakeIn` tells the component when to render again. Tests check 299 ms and 300 ms with a fixed `now`. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: Add: a new dock label slot and a new panel are inert for 300 ms. Changed on 2026-10-20 by `2026-10-20-page-switch-design.md` (PS-R14): a sheet that reopens on the card it last showed is inert for 300 ms, also long after the close. | Round-3 finding C3-4: no test ran the 300 ms timer, so a card that never turned live passed the suite. | `ff6b748` |
| N22-R74 | fix3-views | The banner gets the same inert rule. `bannerSwapOf` keeps a swap from the free banner to an ask, from one ask to another, or from an ask to the free banner, and the buttons stay off for 300 ms. This changes N22-R56 for the banner. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: Add: a new dock label slot and a new panel are inert for 300 ms. The banner swap is gone with the banner. | Round-3 finding B3-2: "Resume agent" turned into the "Resume" of a login ask in the same slot, so one tap answered an ask the user did not read. | `a07c7d8` |
| N22-R75 | fix3-views | The Watch take-over target is a `GestureDetector` with `Gesture.Tap().maxDistance(10)` (`WatchTarget` in `RunScreen.tsx`), shared by the run screen and the lab. A drag on the Watch area does not start a take-over. The run screen regex guard is gone, and the layer guard also forbids a gesture import. | Round-3 findings B3-3 and C3-7: a `Pressable` kept the press through a drag, so a scroll attempt started a take-over, and the source guard failed on harmless edits. | `1582cc1`, device check by the lead |
| N22-R76 | fix3-views | `ChatScreen` closes the product sheet when `agentUiCovers` is true: a shown page, an ask sheet or the consent notice. | Round-3 finding B3-5: a product sheet that mounted after the store sat above the ask sheet and took its taps. | `7a83f9d` |
| N22-R77 | fix3-views | Debug-only traces `agent_ui.sheet_touch` (a touch on the sheet content container with the card key, `live` and the time) and `agent_ui.sheet_state` (`open`, `live`, key on each change). Both sit behind the `__DEV__` guard. | Round-3 findings A3-4 and B3-6: the trace could not tell a disabled button or an inert card from a lost touch. | `5068d86`, Release bundle grep by the lead |
| N22-R78 | lead | A mode generation counter. Swift `ModeState` keeps a `ModeStamp { mode, gen }`. A change of mode adds one to `gen`, and a set to the same mode keeps it. `takeOver()`, `resume()` and `getMode()` reply one stamp, `{ "gen": n, "mode": m }`, read in the same block as the set. `onModeChange` carries `mode` and `gen`. The JS `ModeReply` of kind `mode` and the `mode_changed` event carry `gen`. `readModeStamp` parses both at the boundary, and the store logs `agent_ui.mode_event_invalid` for an event with no valid stamp. `AgentBrowser.getMode()` keeps its `NativeMode` result. The state gains `modeGen`, the generation the model last learned. Rows E1, E2, M2 and M7 read the generation (see each row). The fake native counts generations per process. A read reply of mode `user` with a generation above `modeGen` is a touch the model did not see (row M3a). The N22-R71 example shows no glitch, and the frame property holds on every step, also with events in flight. The pure-model generators give each event the next generation, and a reply the known generation or one below it. The counter lives in one `ModeState` for each controller, and the store lives as long as the agent client of one user, so one store sees one counter. The lab keeps one data store across its client resets. | The model could not order a touch before a call against a touch after its reply (N22-R71). The generation orders them: the echo of a call carries the generation of its reply, so it is never newer. A touch before the call has a lower generation, so the reply wins. A touch after the call has a higher generation, so the touch wins. Row M7 keeps the reply itself as the only proof of mode `agent`, because the resolved property found a `resolved` answer on a newer `agent` event over a `user` reply (seed 28433521). The brief named N22-R20 as the row that chose the user. That row is about the banner slot. The rule that chose the user is N22-R23. An Opus review of the diff found that a read reply of mode `user` with a new generation lost the touch: the model learned `user` with no holder, and the hand-back took the page. Row M3a keeps the page with the user. | Lead, PR branch `abhay/node-22-mode-generation` |
| N22-R80 | lead, round 4 | A stopped hold survives under a new ask. `holdAsk` keeps a `stopped` prior hold in `control.hold` while the ask is held, and `askAborted` keeps it too. Row A2 moves a hold only while no ask is held. When the held ask ends by any answer, the stopped hold is still there, so the page stays with the user until Close. P1 reads: no two held asks, and a held ask coexists only with a `stopped` hold. This changes N22-R65 (which let the hold move away) and rows A2 and M5. | Round-4 finding D4-1: a login or payment ask of a second chat took a stopped page by row A2 or a take-over reply, and "I cannot do this" or "I paid" then handed the page to the agent with no Close. Rule (a), to block the move, left the user with no Close under the sheet. | `fix(agent-ui): keep a stopped hold under a new ask`, tests D4-T1 and D4-T2, planted proof |
| N22-R81 | lead, round 4 | The R53 property names its exits: a stopped hold may change only on `free_resume`, a `mode_changed` with mode `agent`, or a `mode_replied`. Every other event must keep the same hold. P1 also runs from three seeded start states (a free hold with a payment ask, a stopped hold, a held login with a second ask). The frame property skips only the N22-R71 window: from the reply of a resume whose call carries a stored `user` event to the next native event. | Round-4 findings D4-2, D4-3 and D4-4: R53 passed a mutant that dropped a stopped page to `unknown`, P1 never reached the A3-2 trigger, and the quiet-step property missed two mutants that the old property caught. The R8 defect still fails the narrowed property. | the same commit |
| N22-R82 | lead, round 4 | The `worker` Start phase carries no request (the effect carries it). `startsSent` sends only from control `agent`: control `user` with no holder waits for the hand-back. | Round-4 finding D4-5 and the pass-order note: the field had no reader, and the send branch relied on the order of two passes. | the same commit |
| N22-R83 | fix4-views | The payment card pins the total and every flag in a block between the scroll body and the footer, so they stay in view with "I will pay". `askCardOf` returns `pinned` next to `body` and `footer`. The scroll indicators flash when a card mounts. This changes N22-R72. | Round-4 finding E4-W1: the fee rows, the total and the flags came after the lines in the scroll body, so the first view of a multi-line cart showed "I will pay" with no total and no flag. | `bbbb4da`, device check by the lead |
| N22-R84 | fix4-views | The sheet content has `accessible={false}`, so VoiceOver reads the card title, the rows and each button. A source guard pins the prop. | Round-4 finding E4-W2: gorhom makes its content wrapper one accessibility element, so VoiceOver heard "Bottom Sheet, adjustable" and reached no button. | `806581a`, VoiceOver pass open |
| N22-R85 | fix4-views | The ask sheet calls `Keyboard.dismiss()` when it opens, so a React Native keyboard (the chat composer) does not cover the footer. A keyboard inside the agent page is not covered: `Keyboard.dismiss()` does not reach a WKWebView field. | Round-4 finding E4-N1: gorhom moves a sheet for the keyboard only when a sheet input has the focus. | `32d9865` |
| N22-R86 | fix4-views | The banner keys its button row by the banner key, so a press that started on the old ask cannot land on the new one. The banner `Surface` logs `agent_ui.banner_touch` in Debug, and the free button logs its press. `watchTapOf` in `agent-ui-view.ts` builds the Watch tap: enabled by `canTakeOver`, 10 pt max distance, 60 s max duration, and a fake builder tests it. The layer guard also forbids `WatchTarget`. This changes N22-R74, N22-R75 and N22-R77. | Round-4 findings E4-N2, E4-N3, E4-N5 and E4-N6. | `e31b6a5`, `ebd958d`, `a34f72f`, `caf8878` |
| N22-R87 | fix4-views | A card that opens within 1000 ms of the sheet close gets the 300 ms inert time (`closedAt` in `SheetState`). A footer test with a pending mode call pins every label with its `disabled` flag. This changes N22-R73. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: Add: a new dock label slot and a new panel are inert for 300 ms. | Round-4 findings E4-N4 and E4-N7: the gorhom close takes about 840 ms, and a card that opened in that time was live at once in the slot of the old footer. | `561aa4b`, `8d9a4ea`, `06e6bc9` |

### Accepted after round 3, not fixed

- **B3-4.** The Watch page does not move with the stack transition, because the page lives in the layer and follows `route`. Visual only, and the page takes no touch in Watch.
- **C3-17.** The hand-back banner is a touch target over the Watch clip during the resume of a held ask. B2-2 asked for the exits during the hand-back. The window is one resume call.
- **A3 below the bar.** A failed mount read (`no_view`) during a hold sets control `unknown`, releases the held ask, and lets a waiting Start open its resume in the same reduce. The trigger needs `view_mounted` during a hold, and the layer sends it once per store.
- **C3-13 rest.** The decoded Start outcome lives in `agent-ui-select.ts` and in `DECODED_OUTCOME`. The Watch target condition lives in the run screen and in the lab.
- **Node tests cannot render.** Every component-level change survives the suite: reviewer E4 ran 16 such mutations (a plain `View` body, no sheet bounds, a card or banner that is always live, a no-op wake timer, no card key, an inert card that takes touches, the content pan on, a `WatchTarget` in the layer, the old `Pressable` target, a `ChatScreen` that never closes the product sheet), and all 16 pass `vitest`. The pure rules catch 19 of 21 rule mutations. The device run covers the components, so each device-check item names the component it covers.
- **CI is advisory.** `main` has no branch protection and no ruleset, so a red `app-tests` or `agent-contracts` run does not block a merge. The `agent-contracts` job runs only for a PR into `main`, so a stacked PR gets no C4 mirror check until its parent. Owner step: make `tests` and `contracts` required checks on `main`.

Open after this round: a failed hand-back still leaves the mode `unknown` while the native view can stay in user mode, and nothing retries the hand-back until a user action, a mode event or a view mount (N22-R15). Row M8 still shows "browser not ready" when the user's own touch beat a resume. The model trusts the atomic Swift reply (owner F1). With the old Swift module, a touch during a Take over call that replies `agent` would read as the echo.

### Commit messages that do not match their diffs

The branch keeps its history, so these corrections stand here. Reviewer C (round 1) and the trail review found them.

| Commit | The message says | The diff does |
|---|---|---|
| `7c94443` | A Start resumes before `start()` when the mode is unknown. | Only when no mode call is in flight. |
| `2f93b94` | The model never parses a key. | `chatOfStart` matched the key by its prefix until `72adcfa` removed it. |
| `de4cc0c` | Every view reads one pure selector. | The views read raw state in some places (F3 open items below). |
| `7a8bbfb` | The fake checks the mode per action. | The fake checks the mode once per step. |
| `8d0e606` | A new flag fails the build. | `PAYMENT_FLAGS` was a hand list until `ff44b68`. |
| `7fbf8ee` | Nothing else rejects. | True, but one path never settled until `65c7d45`. |
| `85efa09` | `test(...)` title. | It also fixes a model fault: a waiting Start sent `start()` after its task went away. |
| `2c67fe5` | 21 verdict items. | F2 owned 19 act-on items. 21 is its commit count. |
| `391f1ac` | `fix(agent-client)`. | The diff changes only the test fake and its tests. The type is `test`. |
| `9e7311b` | `fix(agent-ui)`. | No reachable input used the old branches, so it is a refactor. It also adds a `declined` answer for an input that the client boundary rejects. |
| `ae938cb` | The property found the cap defect on two seeds. | The property misses a revert in 20 of 20 random runs (C3-5). The example test of a lowered cap is the reliable guard until N22-R63 adds the cap property. |
| `6d89736` | A Start resume opens only from control `unknown`. | The code said `!== 'agent'` until the round-3 fix (C3-12). Both agree on every traced path, because the hand-back runs first. |

### Open items after the F3 round

- No view reads `pending`. `enabled` carries the tap rule.
- Parts of review items C13 and C23 stay: `RunScreen` reads `freeNotice` from state, the banner reads its task from state, and `StepFeed` calls `runViewOf` again.
- The ui-guard style count (review B10) does not count style objects that a view passes by name.
- Some green gates ran with `vitest --maxWorkers=4`, because the comment-lint CLI tests time out at 5 s under machine load. Those tests pass when they run alone. `dfcb7f3` caps the five comment-lint describe blocks at 30 s (N22-R64).
