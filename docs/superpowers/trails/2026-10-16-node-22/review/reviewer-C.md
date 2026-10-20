# Reviewer C: maintainability, types and tests

Head: `d068619`. Base: `5322b8e`. Angle: the next engineer adds an after-alpha card (the address picker or Mini mode) and must not break an invariant.

How I checked:

- I read every file in the diff in full, the node 21 client seams (`api.ts`, `askPort` and `askControl` in `agentClient.ts`), the Swift module, and the spec rows N22-D13, D16, D27, D36, D48 and N22-R1 to R22.
- I ran the node 22 test files: `npx vitest run src/components/agent src/agent/client/testing/lab-worker.test.ts src/lib/chat/history-decode.test.ts src/ui-guard.test.ts`. Result: 8 files, 211 tests, all pass.
- I proved three type gaps with a scratch `tsc` probe outside the repo (`<scratchpad>/typecheck/probe.ts`, extends the repo `tsconfig.json`). The probe compiles with no error. Each finding says "tsc probe" where this applies.
- Other findings are precise traces through the code. I say "trace" for them.

## Findings

### 1. [critical] A failed consent write still starts the task, and a test locks this in

**Location**: `agent-ui-store.ts:78-84` (`saveConsent`), `agent-ui-model.ts:614-622` (`consentAgreed`), `agent-ui-store.test.ts:539` ("a failed grant write logs agent_ui.consent_save_failed, and the Start still runs"). Spec lines 1481 (rule 7) and 1669 (safety invariant 8).

**Finding**: The intent says "no start() before a stored consent grant". The model sets `grant: 'granted'` and emits `[save_consent, resume?, start]` in one batch. `saveConsent` catches the keychain error and returns, so `runBatch` goes on and runs `start()`. Nothing is stored. The in-memory grant also skips the notice for every later Start in the session.

**Evidence**: Trace: `consent_agreed` -> `consentAgreed` -> effects `[save_consent, start]` -> `runBatch` -> `perform(save_consent)` -> `deps.consent.save` throws -> caught at line 81 -> logged -> `perform(start)` -> `deps.agent.start`. The store test at line 539 asserts `payloads(rig, start, 'status')` equals `['started']` after the write fails. The spec contradicts itself: rule 7 says "the batch goes on", and invariant 8 says "No start() before a stored grant ... Enforced by ... the batch order". The batch order cannot enforce a store that is allowed to fail.

**Suggestion**: Make the write an event. `save_consent` dispatches `consent_saved { ok }`. Emit `start` only from `consent_saved { ok: true }`. On failure, keep `grant: 'absent'` and set a Start failure (for example a new `consent_save_failed` kind with copy). Change the store test to assert no `task_start`. Fix the spec rule 7. This also removes one of the ordering dependencies in finding 2.

### 2. [warning] The ordering invariants live in the effect runner, and the Start ignores the result of its own resume

**Location**: `agent-ui-model.ts:597-602` (`startEffects`), `agent-ui-model.ts:445-446` (`ownerReplied`, owner `start` returns `unchanged(state)`), `agent-ui-store.ts:107-115` (`runBatch`).

**Finding**: Two safety orders are not in the pure model. "The resume ends before `start()`" and "the hand-back resume ends before the payment answer" hold only because `runBatch` awaits each effect in sequence, and `perform('resume')` awaits the native reply. The model emits `start` in the same batch as its resume and never reads the resume result. So `start()` runs after a resume that replies `no_view`, `failed` or `user`. With any mode call in flight, `startEffects` sends `start` with no resume at all (the spec lists this as an open gap after N22-R16).

**Evidence**: Trace: `start_tapped` in mode `unknown` -> effects `[resume(seq), start]` -> `runBatch` awaits `modeReplied` -> the reply is `failed` -> `apply(mode_replied)` -> `ownerReplied` case `start` -> no change -> `perform(start)` runs. The first `loadUrl` then meets user mode and returns the withheld page, which is the bug that `7c94443` fixed for the success path only. A future change that runs effects in parallel, or that makes a mode effect fire-and-forget, breaks both orders. Only the store tests would catch it, not the model properties.

**Suggestion**: Put the request in the owner: `{ kind: 'start'; key; request }`. Emit `start` from `ownerReplied` when the judged mode is `agent`. Otherwise set `{ kind: 'idle', failure: { kind: 'unavailable', reason: 'not_ready' } }`. With a mode call in flight, queue the Start on the call instead of skipping the resume. The model then states the order, the property tests can check it, and N22-D37 no longer carries a safety rule.

### 3. [warning] "Which family holds user mode" is written in four places, and two of them are not checked by the compiler

**Location**: `agent-ui-model.ts:148-154` (`AskShapes` phases), `370-381` (`held`), `403` (`askOpened`: `ask.family !== 'listing' && ask.family !== 'approve'`), `474-478` (`takenOver`: `resolve`, `commit`, then `payment`), `710` (`presentationOf`: `payment` gives `paying`, every other family gives `take_over`).

**Finding**: `AskShapes` and `held` are exhaustive and fail the build for a new family. The exclusion list in `askOpened` and the inclusion list in `takenOver` are not. They also have opposite polarity, so a new family lands on the wrong side of one of them by default.

**Evidence**: Trace for a new family `pick` (an address picker with no hold phase). The author adds `pick` to `AskShapes` and adds `case 'pick': return ask` to `held` because the build asks for it. During a free take-over, `askOpened` computes `takesHeld = true`, because the exclusion list does not name `pick`. It appends the unchanged `asking` ask and sets `freeTakeOver: false`. Now nothing holds user mode, so `normalized` opens a hand-back resume. The user loses the page that they are typing on because an unrelated card arrived. For a new family that does hold user mode (for example Mini mode), `takenOver` never picks it, so a touch sets `freeTakeOver` and leaves the ask in `asking`.

**Suggestion**: One mapped table, for example `HOLD: { readonly [F in AskFamily]: { readonly phase: 'taken_over' | 'paying' | null; readonly touchRank: number | null } }`. Derive `held`, `takesHeld`, `takenOver` and the `paying` check in `presentationOf` from it. A new family then fails the build until the table names it.

### 4. [warning] The family and outcome correlation is lost at `answered`, and `choicesOf` returns the widened `Choice[]`

**Location**: `agent-ui-model.ts:308-324` (`choicesOf`), `345-348` (`answerOf`), `356-359` (`ruleOf`), `391-396` (`answered`), `408-416` (`choose`).

**Finding**: `answerOf<F>` is generic, but every production caller passes `OpenAsk` and `FamilyOutcomes[AskFamily]`, so `F` is the full union. The compiler accepts any outcome for any ask. `choicesOf` returns `readonly Choice[]`, so it can offer a choice of another family. The "never approved for commit_method_selected" rule therefore rests on runtime discipline (the `choicesOf` guard plus the `ruleOf` null branch) and on a property test, not on types. N22-R4 says the generic form "removes a cast". It removes the cast and the check with it.

**Evidence**: tsc probe. `answerOf(openAskOf(listingRequest, 0), 'approved', 1)` compiles. A `choicesOf` variant that returns `['approve', 'end']` for `commit` compiles. Only `answerOf(x as AskOf<'listing'>, 'approved', 1)` fails, with TS2345. The model test at line 129 relies on this gap: it loops `answerOf(ask, rule.outcome, ...)` over `OpenAsk`.

**Suggestion**: Parse the raw `Choice` once in `choose`, then dispatch through a function that is generic in the family: `chooseIn<F extends AskFamily>(state, ask: AskOf<F>, choice: FamilyChoices[F])`, with `ANSWER_TABLE[ask.family][choice]` and `choicesOf<F>(ask: AskOf<F>): readonly FamilyChoices[F][]`. The `ruleOf` widening and its null branch go away.

### 5. [warning] Dispatches and lists that a new member does not fail

**Location**: `agent-ui-store.ts:86-105` (`perform`), `agent-ui-model.ts:878-881` (`PAYMENT_FLAGS`), `agent-ui-model.test.ts:512-513` (`CHOICES`, `STATUSES`), `agent-ui-model.test.ts:1232`, `lab-worker.ts:20-55` (`LAB_COMMANDS`, `LabCall.kind`, `LAB_USAGES`).

**Finding**:

- `perform` is an `async` switch with return type `Promise<void>`. A missing case falls through and returns `undefined`, which is a valid `void`. A new `AgentUiEffect` compiles and does nothing at run time.
- `PAYMENT_FLAGS` is a typed array, not a derived one. A new `PaymentFlag` fails the build in `raised` and in `PAYMENT_FLAG_COPY`. After the author fixes those two errors, the flag is computed and never shown. Commit `8d0e606` says "a new kind, status, choice or flag fails the build until the table names it". For flags, this is only partly true.
- The test lists `CHOICES` and `STATUSES` are written by hand. `STATUSES` leaves out `aborted` and `expired`. The test "composerLockOf gives start_open, shopping or null for every status" uses that list, so it does not check every status. The fuzzer never sends those two statuses either.
- The lab names each command three times: in `LAB_COMMANDS`, in the `LabCall.kind` union, and in `LAB_USAGES`.

**Evidence**: tsc probe: a `perform` copy with only `case 'answer'` compiles. For the lists: read the code.

**Suggestion**: Give `perform` a `default` that calls an `assertNever`, or use a handler table mapped over `AgentUiEffect['type']`. Write `const PAYMENT_FLAGS = [...] as const` and derive `PaymentFlag` from it. Derive the test lists from the contract enums, as `kit.test.ts` already does with `HandoffKind.options` (`TaskStatus.options`).

### 6. [warning] The enable rules are written twice, once for the button and once for the reducer guard

**Location**: `agent-ui-model.ts:487-491` (`freeTakeOver`) and `841-847` (`runViewOf.canTakeOver`). `604-612` (`startTapped`) and `799` (`canStart`). `644` (`cancelTapped`) and `800` (`canCancel`). `539` (`free_resume`) and `753` (`bannerOf.canResume`).

**Finding**: Each pair holds the same predicate, written out by hand twice. `canTakeOver` repeats `modeCall === null && mode !== 'user' && !freeTakeOver && presentation watch && surface none` term by term. If one copy changes, the button is on and the tap does nothing, or the reverse. No test ties the pairs together.

**Suggestion**: One named predicate for each action (`canFreeTakeOver(state)`, `canStart(state, key)`, `canCancel(state, key)`, `canFreeResume(state)`). Both the guard and the selector call it.

### 7. [warning] Two "holds user mode" predicates with almost the same name and different rules

**Location**: `agent-ui-model.ts:470-472` (`hasHolder`), `670-672` (`holdsUser`). The test copies the second one at `agent-ui-model.test.ts:614`.

**Finding**: `hasHolder` counts a free take-over always. `holdsUser` counts a free take-over only when `liveChat(state)` is not null. `modeReplied` uses the first, and `normalized` uses the second. A reader cannot tell from the names which rule applies, and a free take-over in a chat whose task just closed is "held" by one and "not held" by the other in the same event. The test oracle is a near copy of `holdsUser`, so it cannot find a mistake in that rule.

**Suggestion**: One predicate with the live-chat rule in its name, for example `freeTakeOverIsLive`. Write the property oracle from the spec text, not from the code.

### 8. [warning] The store life cycle depends on side effects in render, a module `WeakMap` and a phase check at cleanup

**Location**: `AgentUiProvider.tsx:32-59` (`ChatAgentUi`), `agent-ui-store.ts:183-191` (`agentUiFor`). Spec N22-D36.

**Finding**: `useMemo` calls `agentUiFor`, which calls `createAgentUiStore`. That call attaches the port, subscribes to the client, adds a native listener and starts a keychain read, all during render. The `WeakMap` exists only to make this repeat-safe. The cleanup disposes the store only when `agent.phase() === 'stopped'`, which is a guard against the StrictMode double effect. Three mechanisms keep one invariant: one store for each agent life. Each of them is easy to break. A disposed store also stays in the map.

**Suggestion**: Create the store next to the agent. `bindChatAgent` (or `createProductionAgent`) returns `{ agent, ui }`, and `agent.stop()` disposes the store. `ChatAgentUi` then only provides it. `agentUiFor`, the `WeakMap`, the phase check and the test "agentUiFor gives one store and one attachUi call" go away.

### 9. [warning] The Start key is a string, and then two helpers parse it back

**Location**: `agent-ui-model.ts:582-588` (`requestFor` scans every chat), `590-595` (`chatOfStart` matches `start:${encodeURIComponent(chatId)}:` as a prefix), `614-622`, `624-632`.

**Finding**: `consent.openFor` and `start_settled` carry only a `StartKey`. To find the request and the chat again, the model scans all chat slices, and `chatOfStart` repeats the key format of `startKey`. Commit `2f93b94` and N22-R7 say "the model never parses a key". A prefix match on the encoded format is a parse of the key.

**Suggestion**: Keep `{ chatId, toolUseId }` in `consent.openFor`. Put `chatId` in `start_settled`, because the `start` effect already carries `request.chatId`. Then `openStartRequest` covers both uses, and `requestFor` and `chatOfStart` go away.

### 10. [warning] Silent fallbacks hide broken invariants in the store

**Location**: `agent-ui-store.ts:125-128` (`settle` with `isAnswerFor`), `107-115` (`runBatch` catch).

**Finding**:

- When `isAnswerFor(tool, given)` is false, the waiter is removed from the map and its promise never settles. N22-D16 names this exact state as the one to avoid: "A promise that never settles keeps the asks entry and blocks the serial queue of that call key". The state cannot occur today, but the guard turns a broken invariant into a hang.
- `runBatch` catches a rejected `start` or `cancelStart` and only logs it. No `start_settled` or `cancel_settled` follows, so `StartPhase` stays `starting` or `cancelling`. The card then shows a spinner with both buttons off until the Start expires. Trace: `cancel_start` -> `deps.agent.cancelStart` -> `await active.find(key)` (an SQL read) rejects -> the catch at line 111 -> the phase stays `cancelling` -> `startCardOf` gives `busy: 'cancelling'`, `canStart: false`, `canCancel: false`.

**Suggestion**: Reject the waiter on a tool mismatch, so the client sends `cancelled`. In `perform`, map a rejected `start` to `{ kind: 'unavailable', reason: 'not_ready' }` and a rejected `cancelStart` to `'unavailable'`, and dispatch the settle event.

### 11. [warning] States that the contract forbids stay alive as dead branches and dead table rows

**Location**: `agent-ui-model.ts:45` (`HANDOFF_FAMILY.approval`), `121-124` (`handoffFamily`), `126-135` (`familyOf`), `agent-ui-view.ts:147`, `agent-ui-copy.ts:42-45` (`HANDOFF_COPY.approval`), `agent-ui-model.test.ts:177-179`.

**Finding**:

- `handoffFamily` returns early for `kind: 'approval'`, so the value of `HANDOFF_FAMILY.approval` is never read. An engineer who changes it to `commit` sees no effect.
- The `commit` fallback for `kind: 'approval'` with no `approval` field handles input that `checkHandoffInput` rejects (`agent-contracts.ts:3123`). The client parses every control input at the boundary (`agentClient.ts:155`). `HANDOFF_COPY.approval` serves only that dead path.
- `askCopyOf` maps verdict `exact` to the `unsure` copy, but an `exact` listing never opens an ask. The ask type carries the full `ConfirmListingInput`, so the compiler asks for this branch.
- `familyOf` is used only by a test. It repeats the `exact` and family logic of `openAskOf`. The model test then builds a contract-invalid input (`bare`) to cover the dead branch.

**Suggestion**: Narrow the types in the model. Key `HANDOFF_FAMILY` by `Exclude<HandoffKind, 'approval'>`. Give the listing ask `verdict: Exclude<ListingVerdict, 'exact'>`, so `VERDICT_COPY` needs no fallback. Delete `familyOf` and test `openAskOf(...)?.family`.

### 12. [warning] The view derives model rules again, and the derivations differ

**Location**: `agent-ui-view.ts:133-137` (`handoffFacts`), `115-122` (`limitValues`), `95-99` (`startFactsOf`), `agent-ui-model.ts:812-822` (`startRequestOf`), `869-879` (`paymentFlagsOf`).

**Finding**:

- `handoffFacts` finds the commit case from `input.approval === 'commit_method_selected'` and does not read `ask.family`. A new approval kind that `APPROVAL_FAMILY` maps to `commit` would still show the two limit facts.
- "The total limit" has three rules. `limitValues` uses `settings ?? caps`. `startFactsOf` uses `request ?? settings ?? caps`. `paymentFlagsOf` uses `settings` only and raises no limit flag when `settings` is null. A card can show a limit that the flag logic does not use.
- "The target" has two rules. `startRequestOf` takes the first target with `policyMode === 'agent'`. `startFactsOf` falls back to `targets[0]`, so the card can show a store that the agent will not use.

**Suggestion**: Put `totalLimitOf(task)` and `agentTargetOf(task)` in the model and call them from all sites. Switch on `ask.family` in `askCopyOf` for the facts.

### 13. [warning] Selectors and copy maps sit in `.tsx` files, outside the tests, against N22-D13

**Location**: `RunScreen.tsx:66` (`STATUS_RULES[...].watch`), `RunScreen.tsx:73` (raw `state.freeNotice`), `AgentBrowserLayer.tsx:57` (`state.chats.get(...)` for the banner task), `StartCard.tsx:14-40` (`BUSY_COPY`, `OUTCOME_COPY`, `UNAVAILABLE_COPY`, `closedLine`), `StartCard.tsx:53` and `AgentUiProvider.tsx:28-30` (two route pushes), `agent-ui-model.ts:20,835` (the model imports `RUN_COPY`).

**Finding**: N22-D13 says UI logic lives in plain `.ts` files, because no render test harness exists. These selectors and maps have no test. `Surface` carries `task`, but `Banner` does not, so the banner reaches into the state. `StartCard.tsx` has a second `UNAVAILABLE_COPY` with a different key set from the one in `agent-ui-copy.ts:241`. The Watch button builds the run route again instead of using one `openRun`. The pure model returns a display string (`RUN_COPY.working`), so a copy edit changes a model test. Commit `de4cc0c` says "Every view now reads one pure selector". The views that came later do not.

**Suggestion**: Add `watching` and `notice` to `RunView` and `task` to `Banner`. Move `closedLine` and the three maps to `agent-ui-view.ts` and test them. Export one `runRoute(chatId)`. Return `nowLine` as a tagged value (`{ kind: 'working' } | { kind: 'ask'; text }`), and let the view map it to copy.

### 14. [warning] File size: the model is 938 lines with five concerns, and its test is 1298 lines

**Location**: `agent-ui-model.ts`, `agent-ui-model.test.ts`.

**Finding**: The model holds the key helpers, the family and answer tables, the ask and mode rows, the Start and consent rows, the selectors, the payment flags and the frame geometry. The first after-alpha card pushes it past 1000 lines. The test file is already past 1000 lines, with three separate harnesses (`driver`, `traceOf`, `nativeRunOf`).

**Suggestion**: Split before the next card: `agent-ui-model.ts` (state, events, ask and mode rows, `reduceAgentUi`), `agent-ui-start.ts` (Start and consent rows), `agent-ui-select.ts` (selectors), `agent-ui-frame.ts` (`frameOf`, `watchHeight`). Split the test by section M1 to M5 and share the harnesses from one helper file.

### 15. [warning] The property generators are weak in the areas where the next cards add risk

**Location**: `agent-ui-model.test.ts:504-576` (`ASK_IDS`, `arbCommand`, `eventOf`), `agent-ui-model.test.ts:929-1010` (`arbNativeScript`).

**Finding**: Every command uses one chat (`CHAT`). No command sends `start_tapped`, `cancel_tapped`, `consent_*`, `chats_known`, `start_settled` or `cancel_settled`. Snapshots never carry a step. `STATUSES` leaves out `aborted` and `expired`. `PHASES` never gives `stopped`. So `liveChat` over several chats, `elsewhere`, a free take-over in chat A with the route on chat B, and every Start interleaving with a hand-back or an in-flight call are tested only by examples. The intent invariants "no start() before a stored grant" and "settings clamped" have no property.

**Suggestion**: Add a second chat ID, a Start and consent command family, and a property: every `start` effect follows a successful consent save (after finding 1) and a judged `agent` mode (after finding 2).

### 16. [warning] The fake native keeps an old touch model that Swift cannot produce, and it does not read the Swift user-mode golden

**Location**: `fake-native.ts:192-196` (`touch(n)`, one-shot `touchAt`) next to `touchPage` and `modes`, `fake-native.ts:69` (`REFUSED_LOAD` built by hand), `fake-native.ts:212` (`takeoverReply(actions, 0)`), `world.ts:696`, `kit.test.ts:434` ("touch(n) keeps its one-shot meaning").

**Finding**: In Swift, a touch sets `.user` and the mode stays `.user` (`AgentBrowserController.swift:53-56`). The fake now has two touch models. `touch(n)` refuses the rest of one step and leaves the mode `agent`, which cannot happen on a phone. The node 21 world model still drives its properties with it (`world.ts:696`). The fake also has two failure injectors (`failNext`, `failModeNext`) and two `getMode` rules (N22-R1). The Swift golden `StepReply.user-mode.json` exists, but no TypeScript file reads it. The fake builds its user-mode replies from the takeover golden and the navigate-ok timings. No `LoadUrlReply` user-mode golden exists, so `REFUSED_LOAD` is not tied to Swift. The model test adds a third native simulator (`nativeRunOf`, about 80 lines). Commit `7a8bbfb` says "The mode counts at release time, as Swift checks it per action". The fake checks once, at release, and refuses every action.

**Suggestion**: Move `world.ts` to `touchPage` plus a mid-step variant, and delete `touch(n)`. Read `StepReply.user-mode.json` in the fake, and add a `LoadUrlReply.user-mode.json` golden to the Swift golden checks. Give the fake a deferred delivery mode, so the model property can use the fake instead of its own simulator.

### 17. [nit] Names that say one thing and do another

**Location**: `agent-ui-model.ts:352` (`unchanged`) and 26 call sites, `487` (`function freeTakeOver`), `361` (`MODE_EFFECT`), `agent-ui-store.ts:11` (`debug`), `agent-ui-store.test.ts:618`.

**Finding**:

- `unchanged(x)` means "no effects", but 26 call sites pass a changed state, for example `unchanged(replaceAsk(state, ...))`. A reader takes these rows for no-ops.
- The reducer `freeTakeOver(state)` has the same name as the field `state.freeTakeOver`.
- `MODE_EFFECT` exists only to rename the call `read` to the effect `read_mode`. One name for both removes the table.
- The `debug` dependency only forces `noticeReady`. Call it `noticeReady`.
- The store test at line 618 is named "a touch during the mount read leaves the store in agent while the native is user". It asserts that the store is in `user`. The name describes the bug that `1669962` fixed, not the behavior. The test also builds its dependencies by hand instead of with `uiFor`.

### 18. [nit] `ModeCall` allows call and owner pairs that never occur, and an optional field that is always read

**Location**: `agent-ui-model.ts:179-191`, `438-454`.

**Finding**: `call` and `owner` vary on their own, so `{ call: 'read', owner: { kind: 'free' } }` is a valid value. This forces the dead `return unchanged(state)` at line 450. `mount` is always `read`, and `handback` and `start` are always `resume`. Commit `1669962` added `event?:` "so the existing constructors still compile". Every reader must now branch on `undefined`.

**Suggestion**: Make the owner the discriminant and imply the call. Make `event: NativeMode | null` required.

### 19. [nit] Tests that pin implementation details, cannot fail, or measure less than they claim

**Location**: `agent-ui-model.test.ts:136`, `agent-ui-copy.test.ts:8-25,45`, `consent-notice.test.ts:79,82`, `agent-ui-view.test.ts:40-51`, `ui-guard.test.ts:38-43`, `kit.test.ts` ("each table keys every contract value").

**Finding**:

- `expect(checked).toBe(59)` pins a count that changes with any seed or table row.
- The copy test repeats each failure string in `FAILURE_LINES` and `UNAVAILABLE_LINES`, and it asserts `strings.length > 100`.
- `expect([MODEL_PROVIDER, CONTACT_EMAIL]).toEqual([...])` checks two constants against themselves. `not.toMatch(/MODEL_PROVIDER|PROVIDER_RETENTION/)` cannot fail, because the blocks use template literals.
- `heldAsk` in the view test copies the private `held` of the model.
- The UI guard lists the six new view files with `styles: 0`. They hold six `style=` props (`AgentBrowserLayer.tsx:109,111,113`, `RunScreen.tsx:70,71`, `AgentAskSurface.tsx:185`). The computed styles moved into functions and variables, so the `style={{` regex never sees them. The guard no longer measures what its numbers claim.
- The `HandoffKind.options` key check repeats what the mapped type already enforces at compile time. The `seed.kind === kind` check is the useful part.

### 20. [nit] The copy templates are stringly typed, and some texts are copied

**Location**: `agent-ui-copy.ts:260-262` (`fill`), `agent-ui-view.ts:124-127` (`complete`), `agent-ui-copy.test.ts:27,49-54`.

**Finding**: `fill`, the brace regex in `complete` and the `FIELDS` bag in the test approximate what a typed template gives. `complete` silently drops a body or a fact when a field is missing. A typed function such as `(v: { host: string }) => string` lets the compiler check each call site, and the regex and the bag go away. The text "The agent stopped. Restart the app to continue." occurs three times. "This order request is closed." and "The agent works in the store." occur twice each. `STATUS_COPY.at_payment` is reused as the title of the payment card, and `START_CARD_COPY.noAgent` is reused on the run screen. The glyphs `✓` (`RunScreen.tsx:21`) and `•` (`AgentAskSurface.tsx:171`) are fixed strings outside the copy file.

### 21. [nit] Dead exports, and the lab uses its own layer

**Location**: `agent-ui-store.ts:33` (`isAnswerFor`), `agent-ui-model.ts:23,36,49,883,887` (`StartKey`, `HANDOFF_FAMILY`, `APPROVAL_FAMILY`, `WATCH_FRACTION`, `HIDDEN_PLACEMENT`), `lab-worker.ts:22-27,61` (`LabCommand`, `LabLine`, `parseLabLine`), `StartCard.tsx:62` (`StartCardProps`), `AgentBrowserLayer.tsx:18-24,52` (`layerStyle`, `viewStyle`, `onHeight?`), `control-seeds.ts:9`.

**Finding**: No other file imports these value exports. `layerStyle`, `viewStyle` and the optional `onHeight` exist only for the lab. The lab builds its own layer from `LAB_LAYERS` and never calls `layerOf(state)`, so it cannot show the real frame changes (for example the paying banner). `HANDOFF_SEEDS.approval` equals `APPROVAL_SEEDS.unit_price_over_cap`, so the lab has two commands for one input.

### 22. [nit] The answer path has no channel for a picked value

**Location**: `agent-ui-model.ts:58-64` (`FamilyChoices`), `241-242` (`choose`), `179-180` (`ModeOwner.ask.choice`), `335-343` (`ANSWER_BUILDERS`).

**Finding**: This is not a defect today. An address picker must send the chosen value. `Choice` is a closed set of string literals, and the builders take only `(ask, outcome, at)`. `host_approved` works only because it comes from the input. A picker changes `UiAction.choose`, `ModeOwner.ask`, `AnswerRule` and `ANSWER_BUILDERS` together. Keep this in mind when you split the model (finding 14).

### 23. [nit] Whole-state subscriptions re-render large views on every agent step

**Location**: `ChatScreen.tsx` (`useAgentUiState()` for `composerLockOf`), `StartCard.tsx:69`, `RunScreen.tsx:10-12` (`StepFeed` runs `runViewOf` again), `agent-ui-store.ts:57`.

**Finding**: Each snapshot with a new step, and each mode event, gives a new state object. `ChatScreen` and every Start card in the history then render again, to read one value. `StepFeed` runs `runViewOf` (with `presentationOf` and `surfaceOf`) again, after `RunScreen` already has `view.feed`. `apply` also calls every listener when the state did not change.

**Suggestion**: Add `useAgentUiSelector(select, equal)` on top of `useSyncExternalStore`. Pass `feed` to `StepFeed` as a prop. Skip the listener loop when `reduced.state === state`.

## Commit messages against their diffs

I read each message of `git log 5322b8e..HEAD` against `git show` of the commit. These do not match the code:

1. `7c94443` says that the Start resumes first "when the mode is user or unknown". The code also skips the resume whenever any mode call is in flight, including a `take_over` (`agent-ui-model.ts:599`). N22-R16 and the open-gap note in `d068619` state this. The commit does not.
2. `2f93b94` (and N22-R7) says "the model never parses a key". `chatOfStart` matches the encoded key format (finding 9).
3. `de4cc0c` says "Every view now reads one pure selector". The views read raw state (finding 13).
4. `7a8bbfb` says that the fake checks the mode "as Swift checks it per action". The fake checks once, at release time, for the whole step (finding 16).
5. `8d0e606` says that a new flag "fails the build until the table names it". `PAYMENT_FLAGS` does not (finding 5).
6. `7fbf8ee` says "Nothing else rejects". This is true, but the tool-mismatch branch never settles, which N22-D16 forbids (finding 10).

The other commits match their diffs: `7b61889`, `64e265f`, `eb1a6af`, `ee6d392`, `b47aa66`, `b9c8db6`, `cabff45`, `3111d9a`, `0baea65`, `a67b915`, `23af84f`, `01af583`, `471a5b2`, `993ad9e`, `1669962`, `bfbef1d`, `f687495`, `e370b81`, `9099b72`, `d068619`, and the merges `2ecc29e`, `84d5781`, `284150f`, `ac43d3c`, `d6421a1`, `d9444c2`. The spec has one internal contradiction: rule 7 at line 1481 and safety invariant 8 at line 1669 (finding 1).
