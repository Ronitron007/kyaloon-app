# Spec · Node 12 alpha items: UPI hand-off, JS dialogs, tabs and popups, execute_js · 2026-10-23

- Status: draft for owner review.
- Repo: kyaloon-app. Module path: `modules/agent-browser/`.
- Branch: `abhay/node-12-alpha-items`, cut from `origin/main` at `c310400`.
- Inputs: the design decisions of 2026-10-23 (Abhay's session, IDs S1 to S5 and U1.1 to U4.9 in section 7), node 12 spec v1 (`2026-10-05-node-12-agent-browser-design.md`), the phase B spec (`2026-10-10-node-12-phase-b-node-13-core-design.md`), the contract release 5 mirror (`src/agent/contracts/`), and the contract release 4 spec in kyaloonAI (R4).
- Plan: `docs/superpowers/plans/2026-10-23-node-12-alpha-items.md`.

How to read the citations:

- A `path:line` citation points into this worktree at `c310400`. Swift paths start at `modules/agent-browser/ios/Core/Sources/`. `Logic/` is `AgentBrowserLogic/` and `WebKit/` is `AgentBrowserWebKit/`.
- `Contract:n` is line n of `src/agent/contracts/agent-contracts.ts`.
- `R4:n` is line n of kyaloonAI `origin/staging:docs/superpowers/specs/2026-10-10-contract-release-4-design.md`, read from the local kyaloonAI clone.
- The Notion node 12 page of 2026-10-13 is cited from the decisions input. This spec did not read it.

## 1. Status and scope

### 1.1 The four items

| Unit | Item | Actions and events | Behavior at `c310400` |
|---|---|---|---|
| U1 | UPI app hand-off | event `onExternalApp` | `NavigationRule` allows only `https`, `about` and `blob` (`Logic/NavigationRule.swift:4-7`). `decidePolicyFor` cancels every other scheme in both modes and sends no event (`WebKit/WebKitPageDriver.swift:170-177`). |
| U2 | JS dialogs | `answer_dialog`, `[dialog]`, `signals.dialog_open` | No web view has a `uiDelegate` (`WebKit/WebKitPageDriver.swift:179-186`). WebKit closes an alert at once, answers false to a confirm and null to a prompt. The agent never sees the dialog. |
| U3 | Popups and tabs | `new_tab`, `close_tab`, `list_tabs`, event `onNavBlocked` | `window.open` and `target=_blank` do nothing. The driver has a `tabs` array, and nothing appends to it (`WebKit/WebKitPageDriver.swift:10-11`, `:32`). Only `switch_tab` runs (`Logic/StepRunner.swift:300-302`). |
| U4 | `execute_js` | `execute_js`, `world`, `[read] kind=script` | `not_run/not_sent/phase_unavailable` (`Logic/StepRunner.swift:308-309`). |

The release 5 mirror holds every status, reason, read kind and grammar line that this spec uses (S1). This work needs no contract release.

### 1.2 What stays gated

These six actions keep `not_run/not_sent/phase_unavailable` (S2): `screenshot`, `get_cookies`, `set_cookies`, `set_user_agent`, `set_viewport`, `fetch`. The `default:` branch of `StepRunner.act` keeps them (`Logic/StepRunner.swift:308-309`). The check loop at `logic-checks/StepRunnerChecks.swift:698-699` lists exactly these six after this work. The golden `StepReply.phase-unavailable.json` keeps its `screenshot` case (`logic-checks/GoldenChecks.swift:93`).

### 1.3 Out of scope

Nobody builds these items in this work:

- The other phase D actions (section 1.2).
- The universal-link block (spec v1 D25).
- Content mode per host.
- The merchant store API.
- The order gate and the `execute_js` guardrails. Node 18 owns them.
- Screenshots.
- A tab UI for the user.
- Copy changes in node 22.
- Worker prompt text about dialogs, tabs and `world`. Section 8 lists it as a Worker follow-up.

### 1.4 Rules for all four units

- No action in this work returns `timeout` (S3). A side-effect action that runs out of time returns `outcome_unknown/deadline`. The contract makes `timeout` illegal for a side-effect action (Contract:2071).
- Each gated action follows the `get_location` seam (S4). A protocol lives in `AgentBrowserLogic`, the WebKit implementation lives in `AgentBrowserWebKit`, and `StepRunner.init` takes the port as an optional argument. A nil port keeps `phase_unavailable`. A fake goes into `logic-checks/Fakes.swift`. The model is `LocationProvider` (`Logic/Location.swift:12-14`), `CoreLocationProvider` (`WebKit/CoreLocationProvider.swift:8`) and the `location` argument of `StepRunner.init` (`Logic/StepRunner.swift:84`, `:303-305`).
- The units ship in the order U1, U2, U3, U4 (S5). Each unit ends green before the next starts. U3 comes before U4 because U4 reads the active tab.
- Existing rules stay. The runner never runs on the main thread. WebKit calls run on the main thread. Every wait uses a GCD timer (`Logic/Deadline.swift:9-29`). No code comment goes into TypeScript or Swift (repo `CLAUDE.md`).

## 2. Precedence of sources

When two sources disagree, the higher one wins:

1. Owner decisions with a date. The newest one wins. The Notion node 12 page of 2026-10-13 is the newest owner text for this node.
2. The contract. This is the release 5 mirror in `src/agent/contracts/`, with the R4 registry and statuses.
3. Node 12 spec v1 and the phase B spec.
4. The explorer reports of 2026-10-23. They are inputs only. This spec corrects their wrong citations.

The cases where a lower source loses:

| Topic | Loses | Wins |
|---|---|---|
| `execute_js` world | Spec v1 D3: the page world | Owner 2026-10-05: `isolated` is the default (R4:20, R4:64) |
| Script result cap | Spec v1 section 8 rule 6: 15,000 characters | Contract: 6,000 units a block, 8,000 units for all reads (Contract:3030-3032) |
| `new_tab` deadline | Spec v1 section 5: 5 s | Registry: 30,000 ms (Contract:1908, R4:212) |
| `answer_dialog` settle | Spec v1 section 5: settle yes | Registry: `none` (Contract:1903, R4:207) |
| Popup at the tab limit | Spec v1 section 7: the popup loads in the current tab | U3.3: the popup is refused |
| Order gate on dialogs | Spec v1 section 5 and node 06 example C | Owner 2026-10-10: no order gate in the alpha (R4:24) |
| Stage rule for scripts | R4:39 (2026-10-10): no stage blocks for scripts | Owner option B, repeated on the Notion page of 2026-10-13 (open item O2) |

## 3. U1. UPI app hand-off

### 3.1 Behavior

`NavigationRule` sorts every scheme into one of three classes (U1.1):

| Class | Schemes | Result |
|---|---|---|
| Web | `https`, `about`, `blob` | The navigation goes on (a form resubmission stays refused, as today) |
| Payment app | `upi`, `tez`, `phonepe`, `paytmmp`, `credpay`, `bhim` | The web view navigation is cancelled. The hand-off below runs. |
| Other | Every other scheme, and no scheme | The navigation is cancelled, as today |

The rule applies to every frame (U1.2). Payment gateways put their UPI buttons in iframes, so a subframe navigation counts. `decidePolicyFor` runs the rule before it reads `targetFrame`. The same rule runs on the request URL of `createWebViewWith` (U3, section 5.1).

In agent mode (U1.3):

1. Swift cancels the navigation.
2. Swift sends `onExternalApp { scheme, mode: 'agent', outcome: 'blocked' }`.
3. The result of the action that caused the navigation does not change.

Reason: prompt rule 6 tells the model to call `stop_at_payment` before any payment click (kyaloonAI `src/buying/prompt.ts:12`). So this path is rare. A click result of `scope_blocked` would need the action to know which navigation it caused.

In user mode (U1.4):

1. Swift cancels the web view navigation.
2. Swift sends `onExternalApp { scheme, mode: 'user', outcome: 'opening' }`.
3. Swift calls `UIApplication.shared.open(url, options: [:])` with a completion handler.
4. The completion handler gets a Bool. True sends `outcome: 'opened'`. False sends `outcome: 'no_app'`.

Swift does not call `canOpenURL` (U1.5). The app declares no `LSApplicationQueriesSchemes`, and `app.json` does not change. Today `ios.infoPlist` holds only `ITSAppUsesNonExemptEncryption` (`app.json:48-50`).

"Save the journal first" (owner, 2026-10-13) is read as follows (U1.6). The node 21 ledger is the journal. It commits the receipt before a step runs and the result frame before it sends (`src/agent/client/agentClient.ts:762-763`, `:423`, `:429`). The ledger runs with WAL and `synchronous = FULL` (`src/agent/client/ledger.ts:146-147`). The hand-off runs in user mode, and in user mode Swift refuses every action of a step (`Logic/StepRunner.swift:157-159`). So the hand-off needs no extra write. This reading is an assumption. Open item O1 asks the owner to confirm it.

The node 22 UPI fallback copy stays static (U1.7, `src/components/agent/agent-ui-copy.ts:115`). This work makes no UI change.

### 3.2 Statuses and reasons

U1 adds no status and no reason. An action whose page starts a payment-app navigation in agent mode keeps its own result. The reason `scope_blocked/external_scheme` keeps its one use: a model `navigate` to a URL that is not `https` (`Logic/PolicyGate.swift:57-59`).

### 3.3 Events

U1 adds no observation line. It adds one module event.

| Field | Values |
|---|---|
| `scheme` | One of the six payment-app schemes, lowercased |
| `mode` | `agent` or `user` |
| `outcome` | `blocked` (agent mode), `opening`, `opened`, `no_app` (user mode) |

The event carries no URL. A UPI URL holds the payee address and the amount, and the event goes to JavaScript and the lab log.

### 3.4 Threads and timing

- `decidePolicyFor` runs on the main thread. It reads the mode from `ModeState`, which is safe on any thread (`Logic/Ports.swift:19-51`).
- `UIApplication.shared.open` runs on the main thread. Its completion handler runs on the main thread.
- The events go out through a static listener on `AgentBrowserController`, as `modeListener` and `processListener` do (`WebKit/AgentBrowserController.swift:13-14`), and through `sendEvent` in the module (`modules/agent-browser/ios/AgentBrowserModule.swift:11-18`).
- No step waits for the hand-off. No timer starts.

### 3.5 Data shapes and touch points

```swift
public enum SchemeClass: Equatable { case web, paymentApp, refused }
public enum NavigationRule {
  public static let paymentAppSchemes: Set<String>
  public static func classify(scheme: String?) -> SchemeClass
  public static func allows(scheme: String?, isFormResubmission: Bool) -> Bool
}
public enum ExternalAppOutcome: String { case blocked, opening, opened, noApp = "no_app" }
public struct ExternalAppEvent: Equatable { scheme: String; mode: BrowserMode; outcome: ExternalAppOutcome }
public protocol ExternalAppOpener: AnyObject { func open(_ url: URL, completion: @escaping (Bool) -> Void) }
```

Swift:

- `Logic/NavigationRule.swift:3-8`. Add `SchemeClass` and `classify(scheme:)`. `allows` returns true only for the web class, so the existing checks at `logic-checks/PolicyChecks.swift:86-90` keep their meaning.
- New `Logic/ExternalApp.swift`. `ExternalAppOpener`, `ExternalAppEvent`, and one pure function that maps the mode to the steps of section 3.1.
- New `WebKit/SystemAppOpener.swift`. It calls `UIApplication.shared.open(_:options:completionHandler:)`.
- `WebKit/WebKitPageDriver.swift:170-177`. Classify the scheme first. For a payment app, run the hand-off and return `.cancel`. The driver gets the opener, the mode and an event sink from its init or from the controller. Today the driver has no `ModeState` (`WebKit/WebKitPageDriver.swift:8-23`).
- `WebKit/AgentBrowserController.swift:41`, `:75-76`. Pass the mode, the opener and the event sink to the driver. Add a static `externalAppListener`.
- `modules/agent-browser/ios/AgentBrowserModule.swift:9`, `:11-18`. Add `onExternalApp` to `Events` and send it from `OnCreate`.

TypeScript:

- `modules/agent-browser/index.ts:5-9`. Add the typed `addListener('onExternalApp', …)` overload with an `ExternalAppEvent` type.
- `app/(dev)/browser-lab.tsx:59-69`. Subscribe and write each event to the lab output, as the lab does for `onProcessTerminated`.

### 3.6 Pass tests

Logic checks (`logic-checks/PolicyChecks.swift`):

- "navigation: each payment-app scheme is the payment-app class", for all six schemes, upper and lower case.
- "navigation: https, about and blob are the web class".
- "navigation: tel, mailto, itms-apps, http and no scheme are refused".
- "hand-off: agent mode blocks and never opens".
- "hand-off: user mode sends opening, then opened or no_app from the opener's Bool".

XCTest (`Tests/AgentBrowserWebKitTests/ExternalAppTests.swift`, with a stub opener):

- `testAPaymentAppLinkInAgentModeNeverCallsTheOpener`. A page clicks `upi://pay?pa=x@y`. The opener gets 0 calls, and the event is `blocked`.
- `testAPaymentAppLinkInUserModeCallsTheOpenerOnce`. The opener gets 1 call, and the events are `opening`, then `opened`.
- `testAMissingAppSendsNoApp`. The stub returns false. The last event is `no_app`.
- `testAPaymentAppLinkInASubframeIsHandedOff`. A same-origin iframe sets its `location` to a `phonepe:` URL in user mode. The opener gets 1 call.
- `testATelLinkIsCancelledAndOpensNothing`. The opener gets 0 calls in both modes.

## 4. U2. JS dialogs and answer_dialog

### 4.1 Behavior

`DialogRouter` handles the three `WKUIDelegate` panel calls, alert, confirm and prompt, for every tab (U2.1). WebKit blocks the page JavaScript of a tab until its panel handler runs. So a tab has at most one pending dialog.

WebKit allows one `uiDelegate` per web view, and U3 adds two tab calls to the same delegate. So the driver is the `uiDelegate` of each tab, and it passes the three panel calls to `DialogRouter` (D1).

In agent mode, the router holds the handler (U2.2):

1. A held dialog ends the in-flight runtime wait at once. `watchDialogs` does this, beside `watchCommits`.
2. The action that ran when the dialog opened returns `ok`. The dialog is page evidence that the page handled the event. Review note RN3 covers an action with a read kind.
3. The later actions of the batch return `not_run/after_dialog`.
4. Swift drops the late runtime reply. The `OneShot` of `Deadline.wait` already does this (`Logic/Deadline.swift:31-42`).
5. Settle does not run after the action, because the page JavaScript cannot run.

While a dialog is pending on the active tab (U2.3):

- Swift composes the page with no runtime call (section 4.3). This holds for `observe` and for the page of a step reply.
- Each action that needs page JavaScript returns `not_run/dialog_open` with no runtime call. These actions are the 14 page actions (`Logic/StepRunner.swift:5-9`) and `execute_js` (D2). The stop rule then gives `after_failure` to the rest of the batch (`Logic/StepRunner.swift:258-259`).
- `readChore` returns `no_runtime` at once with no runtime call (D3). The hand-back code already treats a `failed` chore read as "not done" and keeps watching (`src/components/agent/agent-ui-hand-back.ts:100-109`).

`answer_dialog` must be action 0 (I03, Contract:2021). The TypeScript adapter checks I03 on every request, because the `StepRequest` schema runs the batch check (Contract:4030). Swift does not check it again.

| Pending dialog | `accept` | `text` | Handler gets | Result |
|---|---|---|---|---|
| alert | true or false | absent | dismissed | `ok` |
| confirm | true | absent | true | `ok` |
| confirm | false | absent | false | `ok` |
| prompt | true | present | the text | `ok` |
| prompt | true | absent | the default, or `""` when the prompt has no default (D4) | `ok` |
| prompt | false | absent | null | `ok` |
| alert or confirm | true | present | nothing | `not_run/invalid_action` |
| none | any | any | nothing | `not_run/no_dialog` |

The contract does not allow `text` with `accept: false` (Contract:1775-1776). After the answer, the page JavaScript runs again. So the result is `ok`, and settle stays `none` (U2.4, Contract:1903). The next action of the batch runs on the resumed page.

A dialog stays pending across steps (U2.5). It ends at the first of these events:

| End | Handler gets |
|---|---|
| `answer_dialog` | The answer of the table above |
| A main-frame navigation of its tab | The default |
| Its tab closes (U3) | The default |
| `clearTask` | The default |
| 120 s after the dialog opened | The default |

The default is: alert dismissed, confirm false, prompt null. Time with a pending dialog on the active tab does not count toward the 120 s dead-tab watchdog (`silentSinceMs`, `Logic/StepRunner.swift:29`, `:426-440`). The watchdog never rebuilds a tab with a pending dialog.

In user mode (U2.6):

- A dialog that opens in user mode shows as a native `UIAlertController` with the page text and the same buttons. The user's tap resolves the handler.
- A dialog that is pending when the user takes over shows the same way at the moment of the mode change.
- The controller presents the alert from the top view controller of the browser's window.
- Page reads stay withheld in user mode (D51 of spec v1, `Logic/StepRunner.swift:470`).

`answer_dialog accept: true` always runs (U2.7). No order gate exists in the alpha (owner 2026-10-10, R4:24, R4:39, R4:186). Node 18 adds `commit_blocked/order_dialog`. Open item O4 records the risk.

Swift never produces `beforeunload` (U2.8). iOS has no public delegate call for it.

A dialog in a background tab follows the same lifetime (U2.9). The observation shows only the dialog of the active tab. `answer_dialog` answers only the dialog of the active tab.

### 4.2 Statuses and reasons

| Case | Status/reason | Contract |
|---|---|---|
| The action that opened the dialog, with no read kind | `ok` | U2.2 |
| The action that opened the dialog, with a read kind | `not_run/dialog_open` | RN3 |
| A later action of that batch | `not_run/after_dialog` | Contract:1612 |
| A page action or `execute_js` while a dialog is pending | `not_run/dialog_open` | Contract:1629 |
| `answer_dialog` with an answer | `ok` | U2.4 |
| `answer_dialog` with no pending dialog | `not_run/no_dialog` | Contract:1628 |
| `answer_dialog` with `text` on an alert or a confirm | `not_run/invalid_action` | Contract:1633 |
| `answer_dialog` in user mode | `refused_user_control/user_control` | `Logic/StepRunner.swift:157-159` |

The result order stays legal under I05: `ok` results, then one `not_run/dialog_open`, then `after_*` results (Contract:2173-2195).

### 4.3 Observation lines

A dialog page looks like this:

```text
<<PAGE>>
[page] host="blinkit.com" path="/cart" stage=cart tab=0 tabs=1 title="Cart | Blinkit"
[dialog] kind=confirm text="Remove Whey Protein 2 lb from the cart?"
[content] unavailable reason=dialog_open
[signals] dialog_open=true
<</PAGE>>
```

- The `[dialog]` line comes after `[page]` and before `[blocking]` (`src/agent/contracts/observation-v2.ebnf:12-14`, `:18`). The page has no `[view]`, no `[blocking]`, no `[offscreen]` and no `[frames]`, because those parts come from the runtime.
- `kind` is `alert`, `confirm` or `prompt`. A prompt with a default text adds ` default="…"`.
- `text` and `default` are page strings. Swift sanitizes them (`Logic/PageString.swift:6-8`) and cuts them at 500 units (`Logic/PageString.swift:10-20`, Contract:3027, Contract:3050-3055).
- `stage=` is the last stage that Swift saw for the active document (D5). Swift keeps it from `observe`, from `ActOutcome.before.stage` and from `SettleOutcome.stage`. With no stage for the active document, the stage is `unknown`.
- `signals` holds only `dialog_open: true`. `observation_meta.fallback` is absent. I06 needs all three facts together (Contract:3155-3159).
- The page title and URL come from the web view, which is UI-process state. They do not need page JavaScript (`WebKit/WebKitPageDriver.swift:37-48`).

### 4.4 Threads and timing

- WebKit calls the three panel methods on the main thread. `DialogRouter` keeps its state on the main thread.
- The runner reads the router through `DialogPort`. Each call hops to the main thread with `DispatchQueue.main.sync`, as `WebKitPageDriver.onMain` does (`WebKit/WebKitPageDriver.swift:224-226`). The runner never runs on the main thread (`WebKit/WebKitRuntime.swift:54`), so the hop cannot deadlock.
- `watchDialogs` keeps its watchers under a lock, as `commitWatchers` does (`WebKit/WebKitPageDriver.swift:16-18`, `:118-126`). A watcher that registers while the active tab already has a pending dialog fires at once. This closes the gap between the pre-check of the runner and the start of a runtime call.
- `WebKitRuntime.evaluate` registers both watchers (`WebKit/WebKitRuntime.swift:105-117`). A dialog ends the wait with a new `Settled.dialog` case. `run` and `checkVersion` map it to `.invalid` (`WebKit/WebKitRuntime.swift:69-76`, `:89-101`). The runner then reads the port and applies section 4.1.
- The 120 s lifetime is one GCD timer per held dialog on the main queue. Its limit is a setting, `DialogRule.lifetimeMs = 120_000`.
- `answer_dialog` has the registry deadline of 5,000 ms, capped by the step (Contract:1903). The answer is one hop to the main thread.

### 4.5 Data shapes and touch points

```swift
public enum DialogKind: String, Codable, Equatable { case alert, confirm, prompt }
public struct DialogFacts: Equatable { kind: DialogKind; text: String; defaultText: String? }
public enum DialogReply: Equatable { case dismiss; case confirm(Bool); case prompt(String?) }
public enum DialogRule {
  public static let lifetimeMs = 120_000
  public static func reply(to facts: DialogFacts, accept: Bool, text: String?) -> DialogReply?
  public static func fallback(for kind: DialogKind) -> DialogReply
}
public protocol DialogPort: AnyObject {
  func activeDialog() -> DialogFacts?
  func answerActive(_ reply: DialogReply) -> Bool
  func endAll()
}
```

`DialogRule.reply` returns nil for the `invalid_action` row of section 4.1. `answerActive` returns false when the dialog ended before the answer arrived. The runner then returns `not_run/no_dialog`.

Swift:

- New `Logic/Dialogs.swift`. The types above.
- `Logic/ContractTypes.swift:77-88`. `Signals` gets `dialogOpen: Bool?`. The encoder writes `dialog_open`.
- `Logic/ObservationComposer.swift:28-33`. `compose` takes an optional `DialogFacts`. `Draft` keeps the dialog line apart from `sections` (`:98-101`), so `budgetFallback` cannot drop it (`:133-141`). `fallback` returns nil for `dialog_open` (`:119-122`). `signalsLine` adds `dialog_open` last, in the order of `SIGNAL_KEYS` (`:279-291`, Contract:2091-2105).
- `Logic/StepRunner.swift`:
  - `init` gets `dialogs: DialogPort? = nil` (`:77-95`). A nil port keeps `answer_dialog` at `phase_unavailable`.
  - The action loop checks the port before each page action (`:153-173`).
  - `act` gets the `answer_dialog` case (`:280-310`).
  - `pageAct` and `settle` read the port after each runtime call (`:338-399`).
  - `Stop` gets `afterDialog` (`:38-47`).
  - The stop rule puts the dialog first (`:249-264`).
  - `call`, `tabIsDead` and `deadTab` skip a tab with a pending dialog (`:426-449`).
  - `page` composes the dialog page (`:468-481`).
  - `clear` calls `endAll` (`:102-105`).
  - `readChore` refuses at once (`:205-210`).
  - The runner keeps the last stage per document for D5.
- New `WebKit/DialogRouter.swift`. It holds the pending dialogs per web view, the lifetime timers and the user-mode alert. It implements `DialogPort`.
- `WebKit/WebKitPageDriver.swift`:
  - The driver conforms to `WKUIDelegate`, and `makeWebView` sets `uiDelegate` (`:179-186`).
  - `watchDialogs` and `unwatchDialogs` sit next to `watchCommits` (`:118-126`).
  - A main-frame navigation of a tab with a pending dialog ends that dialog with the default (`:170-177`).
- `WebKit/WebKitRuntime.swift:47-51`, `:105-117`. Add `Settled.dialog` and register the dialog watcher.
- `WebKit/AgentBrowserController.swift:44-57`, `:66-69`. Build the router, pass it to `StepRunner`, and present a pending dialog when the mode becomes `user`.

TypeScript:

- No contract change. `src/agent/client/results.ts` does not change.
- Goldens through `logic-checks --write-golden`:
  - `PageSnapshot.dialog-confirm.json`.
  - The step pairs `answer-dialog`, `no-dialog` and `after-dialog`.
  - The existing loop of `src/agent/browser/nativeGolden.test.ts:27-33` checks each schema. This includes I06. The loop at `:58-65` checks each step pair.
- `src/agent/browser/composerGolden.test.ts:23-33`. Add a case: `PageSnapshot.dialog-confirm.json` parses, and `renderObservation` of the parsed document equals its observation text byte for byte.
- `src/components/agent/agent-ui-hand-back.test.ts`. Add a case: a `failed` chore read while the watch is `settling` returns the watch to `watching` and never returns control.

### 4.6 Pass tests

Logic checks (new `logic-checks/DialogChecks.swift`, with a `FakeDialogs` port in `Fakes.swift`):

- "dialog: a click that opens a confirm is ok, and the next action is after_dialog".
- "dialog: a get_text that a dialog interrupts is not_run dialog_open" (RN3).
- "dialog: the page has [dialog], [content] unavailable reason=dialog_open, dialog_open=true and no fallback".
- "dialog: the dialog page keeps the last stage of the document".
- "dialog: a click while a dialog is pending is not_run dialog_open with no runtime call".
- "dialog: answer_dialog with no dialog is not_run no_dialog".
- "dialog: answer_dialog with text on a confirm is not_run invalid_action".
- "dialog: each row of the answer table gives its handler reply".
- "dialog: the fallback is dismiss, false and null".
- "dialog: a pending dialog keeps silentSinceMs nil, and the watchdog never rebuilds".
- "dialog: clear ends every pending dialog".
- "dialog: a dialog line of 600 units is cut to 500".

XCTest (new `Tests/AgentBrowserWebKitTests/DialogRouterTests.swift`, on a `loadHTMLString` page):

- `testAnAlertEndsTheRuntimeWaitAndShowsInTheObservation`.
- `testAConfirmAnsweredTrueResumesThePageWithTrue`.
- `testAConfirmAnsweredFalseResumesThePageWithFalse`.
- `testAPromptAnsweredWithTextReturnsTheText`.
- `testAnUnansweredConfirmGetsFalseAfterItsLifetime`. The test sets a short lifetime.
- `testAnAlertInUserModeShowsAnAlertController`.

## 5. U3. Popups and tabs

### 5.1 Behavior

`createWebViewWith` builds a real tab (U3.1):

1. WebKit passes a `WKWebViewConfiguration`. The new web view uses that configuration. It keeps the data store, the runtime user script and `window.opener`. `makeWebView` and `rebuildActiveTab` use `self.configuration` (`WebKit/WebKitPageDriver.swift:107`, `:179-186`), so they cannot make a popup.
2. The driver sets both delegates on the new web view.
3. The driver appends the tab and makes it active.
4. The driver records the opener of the tab.

The driver sets `preferences.javaScriptCanOpenWindowsAutomatically = true` in `init` (`WebKit/WebKitPageDriver.swift:25-33`). Agent clicks are synthetic events (`src/agent/runtime/act/pointer.ts:26-29`, `:36-46`), and the popup blocker of WebKit can stop a `window.open` that has no user gesture.

The popup request URL goes through two rules before the tab exists (U3.2, amended 2026-10-23 for RN1):

1. The scheme rule of U1, in both modes. A payment-app scheme runs the U1 hand-off. Any other refused scheme is refused.
2. The host rule, in agent mode only. An `https` popup opens when its host is in the task scope (`TaskScope.allows`, `Logic/PolicyGate.swift:8-17`) or is a payment host (`SitePolicy.isPaymentHost`, `Logic/PolicyGate.swift:37-40`). The checkout-route refusal of `checkNavigate` does not apply to a popup. It stays for the model's `navigate` and `new_tab`. `about:` and `blob:` URLs have no host, so they skip the host rule (D6).

In user mode a popup gets only the scheme rule. That is the same rule as a page navigation in the main frame today (`WebKit/WebKitPageDriver.swift:170-177`): the user is in control, and the scope exists to hold the agent. The later navigations of the new tab go through the normal navigation policy.

A refused popup returns nil and sends `onNavBlocked`. The click result does not change. In agent mode with no configured task, the host rule refuses every `https` popup (D7).

The tab limit is 3 (U3.3, Contract:2139). At the limit, `createWebViewWith` returns nil and sends `onNavBlocked { reason: 'tab_limit' }`. The popup does not replace the current page, because that loses `window.opener` and the merchant page.

`new_tab` (U3.4):

- `{url}` and `{target_id, url}` pass the scope gate of `navigate`, then open a new active tab on that URL. The driver uses `self.configuration`, so the tab has no opener.
- `{}` opens `about:blank`.
- At the limit, the result is `not_run/tab_limit`.
- The load result maps as for `navigate` (`Logic/StepRunner.swift:458-466`). A load that runs out of time is `ok` with the detail `load_incomplete`.
- The registry gives 30,000 ms, capped by the step, and settle `auto` (Contract:1908). `new_tab` is a navigation action, so it is always last in the batch. `after_new_tab` never follows a `new_tab` in practice.

When an action other than `new_tab` makes the tab count rise, a popup opened during it. The action keeps its own result, and the rest of the batch gets `not_run/after_new_tab` (D8). This check comes before the navigation check of the stop rule (`Logic/StepRunner.swift:256-257`).

`switch_tab` stays as it is (U3.5, `Logic/StepRunner.swift:300-302`). `close_tab {index}`:

- It closes that tab. With one tab open, the result is `not_run/invalid_action`. A missing index gives `not_run/tab_missing`.
- The indexes compact after a close.
- When the active tab closes, the new active tab is its opener if the opener is still open. Else it is the tab at the next lower index. Else it is index 0.
- When another tab closes, the active tab stays the same tab. Its index can drop by one.
- `window.close()` calls `webViewDidClose`. The driver applies the same rules. It ignores the call for the last tab.

`list_tabs` (U3.6) returns one read line per tab. The format is R4:289: `<index> host=<host> title=<title>`, with `*` before the line of the active tab. `host` is the lowercased host of the tab URL, or `none` when the URL has no host (D9). `title` is the page title, cut at 120 units. Both are page strings. A line holds at most 300 units (Contract:3034).

The document counter (U3.7):

- The counter rises on every main-frame commit in any tab, as phase B section 5.1 says.
- `switch_tab` and `close_tab` also make it rise, so refs from another tab go stale and the version probe runs again (`WebKit/WebKitRuntime.swift:79-103`).
- `watchCommits` ends an in-flight runtime wait only for a commit in the active tab.
- `documentCounter`, which the runner and the runtime read, returns the number of the active document (D10). A commit in a background tab gives that tab a new number. The number of the active tab does not change. Reason: `WebKitRuntime.run` makes a call `.invalid` when the counter changes during it (`WebKit/WebKitRuntime.swift:68`), and `pageAct` marks the action as navigated (`Logic/StepRunner.swift:349`). Without D10, a background commit would cut a call on the active tab. The ref base stays `number × 100,000` (`Logic/RuntimeBridgeTypes.swift:3-7`). Every number comes from one sequence, so bases stay unique across tabs.

A popup tab closes when it dies (U3.8). This covers a terminated web content process (`WebKit/WebKitPageDriver.swift:155-168`) and the dead-tab watchdog (`Logic/StepRunner.swift:442-449`). A rebuild cannot restore `window.opener`. A popup tab is a tab that `createWebViewWith` made. The other tabs keep the existing rebuild (D11). When a popup is the only tab left, it keeps the rebuild too, because a close is not possible. The watchdog result for a closed popup is `outcome_unknown/no_response` with the detail `tab_closed`.

In user mode, popups open as tabs too (U3.9). Payment popups open while the user pays. The controller shows the active tab (`WebKit/AgentBrowserController.swift:75`, `:133-139`). When the popup closes, the active tab goes back to the opener by the close rule.

### 5.2 Statuses and reasons

| Action or case | Status/reason |
|---|---|
| `new_tab` loaded | `ok`, or `ok` with the detail `load_incomplete` |
| `new_tab` load failed | `no_effect/no_change`, detail `load_failed` |
| `new_tab` web content process died | `outcome_unknown/process_terminated` |
| `new_tab` URL not `https` | `scope_blocked/external_scheme` |
| `new_tab` host outside the scope | `scope_blocked/host_outside_scope` |
| `new_tab` target and URL do not match | `not_run/target_unknown` |
| `new_tab` to a checkout route | `commit_blocked/cart_cta`, detail `checkout_route` |
| `new_tab` at the limit | `not_run/tab_limit` (Contract:1640) |
| `switch_tab` to a missing index | `not_run/tab_missing` (`Logic/StepRunner.swift:302`) |
| `close_tab` ok | `ok` |
| `close_tab` of a missing index | `not_run/tab_missing` |
| `close_tab` with one tab open | `not_run/invalid_action` |
| `list_tabs` | `ok` with one `[read] kind=tabs` block |
| An action after one that opened a popup | `not_run/after_new_tab` |
| A dead popup tab | `outcome_unknown/no_response`, detail `tab_closed` |

The result echoes `target_id` for `new_tab` with a target. The contract echo rule covers `navigate` and `new_tab` (Contract:2241-2246). `StepRunner.echo` echoes it only for `navigate` today (`Logic/StepRunner.swift:451-456`). So does the check helper `echoesCall` (`logic-checks/StepRunnerChecks.swift:716-720`). Both change. The golden pairs fail I04 without this change (`src/agent/browser/nativeGolden.test.ts:58-65`).

### 5.3 Observation lines

After a popup or a `new_tab`, the page line shows the new tab:

```text
[page] host="checkout.razorpay.com" path="/v1/checkout/public" stage=payment tab=1 tabs=2 title="Razorpay Checkout"
```

A `list_tabs` read:

```text
[read] index=0 kind=tabs chars=92
  text "0 host=blinkit.com title=Cart | Blinkit"
  text "*1 host=checkout.razorpay.com title=Razorpay Checkout"
```

An `about:blank` tab has no `https` URL. Its snapshot URL is `https://invalid.local/unavailable` and its stage is `unknown` (`Logic/ObservationBuilder.swift:25-33`, `:55-64`).

### 5.4 Events

`onNavBlocked { reason }` (U3.2, U3.3). `reason` is one of `external_scheme`, `host_outside_scope`, `checkout_route`, `target_unknown` or `tab_limit`. The event carries no URL.

### 5.5 Threads and timing

- `createWebViewWith` and `webViewDidClose` run on the main thread. The tab array, the active index, the opener map and the per-web-view maps stay main-confined (`WebKit/WebKitPageDriver.swift:10-15`).
- The scope check of a popup needs the task scope, which the runner keeps under its lock (`Logic/StepRunner.swift:24-25`). The runner gets `popupDecision(for: URL?) -> PopupDecision`. It reads the scope under the lock and calls `PopupGate`. The driver calls it through a closure that the controller sets.
- The document sequence and the per-tab numbers stay under `documentLock` (`WebKit/WebKitPageDriver.swift:16-17`, `:54-56`).
- A close cleans every per-web-view map: `pending`, `mainFrameMethod`, `lastCommittedGet`, `terminated` (`WebKit/WebKitPageDriver.swift:12-15`), the opener map and the pending dialog of U2.
- `new_tab` has 30,000 ms. `switch_tab`, `close_tab` and `list_tabs` have 5,000 ms. All are capped by the step (Contract:1908-1911).

### 5.6 Data shapes and touch points

```swift
public enum TabOpen: Equatable { case opened(LoadOutcome), atLimit }
public enum TabClose: Equatable { case closed, missing, lastTab }
public struct TabFacts: Equatable { index: Int; url: URL?; title: String; active: Bool }
public enum PopupDecision: Equatable { case open, paymentApp, block(reason: String) }
public protocol TabPort: AnyObject {
  func openTab(_ url: URL?, deadlineMs: Int) -> TabOpen
  func closeTab(at index: Int) -> TabClose
  func listTabs() -> [TabFacts]
}
public enum TabRule {
  public static let maxTabs = 3
  public static func activeAfterClose(closing: Int, active: Int, opener: Int?, count: Int) -> Int
  public static func readLines(_ tabs: [TabFacts]) -> [String]
}
public enum PopupGate { public static func check(url: URL?, scope: TaskScope?, mode: BrowserMode) -> PopupDecision }
public enum RebuildOutcome: Equatable { case rebuilt, closed, refused }
```

Swift:

- New `Logic/Tabs.swift`. The types above. `TabRule` and `PopupGate` are pure, so logic checks cover them.
- `Logic/Ports.swift:74-86`. `rebuildActiveTab(at:) -> Bool` becomes `recoverActiveTab(at:) -> RebuildOutcome`. The one caller is `deadTab` (`Logic/StepRunner.swift:442-449`). The other users are `FakeDriver` and `testRebuildActiveTab`.
- `Logic/StepRunner.swift`:
  - `init` gets `tabs: TabPort? = nil`. A nil port keeps `new_tab`, `close_tab` and `list_tabs` at `phase_unavailable`.
  - `act` gets the three cases (`:280-310`).
  - The stop rule gets `after_new_tab` (D8, `:249-264`).
  - `echo` covers `new_tab` (`:451-456`).
  - `deadTab` maps `RebuildOutcome` to the details `tab_rebuilt`, `tab_closed` and `tab_unresponsive` (`:442-449`).
  - Add `popupDecision(for:)`.
- `WebKit/WebKitPageDriver.swift`:
  - `init` sets the popup preference (`:25-33`).
  - Add `createWebViewWith` and `webViewDidClose` as `WKUIDelegate` calls.
  - The driver implements `TabPort`.
  - `switchTab` makes the counter rise (`:80-87`).
  - `didCommit` gives the committed tab a new number and calls the commit watchers only for the active tab (`:140-153`).
  - `documentCounter` reads the number of the active tab (`:54-56`).
  - A process termination closes a popup tab (`:155-168`).
  - `recoverActiveTab` closes a popup tab (`:93-112`).
- `WebKit/AgentBrowserController.swift:44-57`, `:75`. Pass the driver as `tabs`. Set the popup decision closure. Add a static `navBlockedListener`.
- `modules/agent-browser/ios/AgentBrowserModule.swift:9`. Add `onNavBlocked` to `Events`.

TypeScript:

- `src/agent/client/testing/fake-native.ts:128-133`. `echoOf` echoes `new_tab.target_id` as the contract does. Production already echoes through `results.ts`.
- `modules/agent-browser/index.ts:5-9`. Add the typed `onNavBlocked` listener.
- `app/(dev)/browser-lab.tsx:59-69`. Log `onNavBlocked`.
- Goldens through `logic-checks --write-golden`:
  - The step pairs `new-tab-url`, `new-tab-target`, `tab-limit`, `close-tab`, `tab-missing` and `list-tabs`.
  - The `new-tab-url` page shows `tab=1 tabs=2`.
  - `nativeGolden.test.ts` checks them with no change.
- `src/agent/client/results.ts:90-104` already turns `new_tab.target_id` into `{target_id, url}`. It does not change.

### 5.7 Pass tests

Logic checks (new `logic-checks/TabChecks.swift`, with a `FakeTabs` port):

- "tabs: new_tab at the limit is not_run tab_limit".
- "tabs: new_tab {} opens about:blank".
- "tabs: new_tab outside the scope is scope_blocked and opens nothing".
- "tabs: new_tab with a target echoes target_id".
- "tabs: close_tab with one tab is not_run invalid_action".
- "tabs: close_tab of the active tab moves to its opener, else the next lower index, else 0", one case each.
- "tabs: close_tab of a lower tab keeps the same active tab at index minus one".
- "tabs: switch_tab and close_tab raise the document counter".
- "tabs: a click that opens a popup is ok and the rest is after_new_tab".
- "tabs: list_tabs lines have the index, host and title, and a star before the active line".
- "tabs: a dead popup tab is closed with detail tab_closed".
- "popup: about:blank opens, an out-of-scope https URL is blocked in agent mode and opens in user mode, a payment host with a checkout path opens in agent mode, a upi: URL is a payment app".

XCTest (new `Tests/AgentBrowserWebKitTests/TabTests.swift`):

- `testWindowOpenMakesATabWithAnOpener`. A page calls `window.open` from a synthetic click. The tab count is 2, and `window.opener !== null` in the new tab.
- `testWindowCloseClosesThePopupAndReturnsToTheOpener`.
- `testAnOutOfScopePopupIsBlocked`. The tab count stays 1, and `onNavBlocked` fires once.
- `testTheFourthPopupIsBlocked`. Three tabs open. The fourth `window.open` returns null, and the reason is `tab_limit`.
- `testABackgroundCommitDoesNotEndACallOnTheActiveTab` (D10).
- `testRebuildActiveTab` (existing, `Tests/AgentBrowserWebKitTests/RuntimeInjectionTests.swift:136`). It reads `RebuildOutcome.rebuilt`.

## 6. U4. execute_js and world

### 6.1 Behavior

The world (U4.1):

| `world` | Content world |
|---|---|
| absent | `isolated` (owner 2026-10-05, R4:64) |
| `isolated` | `WKContentWorld.world(name: "kyaloon-scratch")` |
| `page` | `WKContentWorld.page` |

A script never runs in `kyaloon-agent` (`WebKit/WebKitRuntime.swift:9`, `:14`). Globals that a script sets in `kyaloon-scratch` stay until the next document. A new document starts an empty world.

The script is a function body, as `callAsyncJavaScript` runs it (U4.2). The model writes `return …`. Swift awaits a returned promise. The Worker tool text must say this. Today it does not, so section 8 lists a Worker follow-up.

The stage rule (U4.3, owner option B of 2026-10-05, repeated on the Notion page of 2026-10-13):

| Stage | `isolated` | `page` |
|---|---|---|
| `login`, `payment` | `not_run/stage_not_allowed` | `not_run/stage_not_allowed` |
| `cart`, `address`, `slot`, `unknown` | runs | `not_run/stage_not_allowed` |
| `search`, `listing`, `product`, `confirmation`, `challenge`, `account` | runs | runs |

- A focused secret field refuses both worlds with `not_run/field_not_allowed`. The decision names password, OTP, card number, CVV and UPI PIN. The existing detector also covers PAN and Aadhaar (RN5).
- `unknown` is in the cart row because stage detection can miss a checkout page. The owner can relax this default (open item O3).
- The runtime never reports `slot` today. The stage rule has `slot` only through a site hint (`src/agent/runtime/reader/stage.ts:43`), and no site hint maps a path to `slot` (`src/agent/runtime/reader/siteHints.ts:6-25`). A slot page reads as another stage or as `unknown`.
- Section 8 records the conflict with R4:39 (open item O2).

The stage probe (U4.4):

- A new runtime call, `__ky.probe({payment_hosts})`, returns `{stage, secret_focused}`.
- `stage` comes from the existing stage reader (`src/agent/runtime/reader/stage.ts:57-63`). The call passes the payment hosts, as `chore` does (`src/agent/runtime/reader/chore.ts:6-9`, `Logic/RuntimeBridgeTypes.swift:410-420`).
- `secret_focused` is `isSecretField` of the focused element (`src/agent/runtime/reader/fields.ts:151-153`). The probe walks down open shadow roots from `document.activeElement`.
- A focused field inside a cross-origin iframe is not visible to the probe. A payment frame on a payment host makes the stage `payment` (`src/agent/runtime/reader/stage.ts:39`, `:72`), so the payment row covers it.
- Swift calls the probe in `kyaloon-agent` right before the script. The probe follows the version check of every runtime call.
- A probe that fails, runs out of time or gives a reply that does not decode refuses the script with `not_run/stage_not_allowed`, detail `probe_failed`. The rule fails closed.

The run (U4.5):

1. Swift wraps the script with a small normalizer in the same world.
2. The normalizer turns a DOM node into `{nodeName, id, text}`, with `text` cut at 300 units (D12).
3. It calls the `toJSON` method of a value that has one, such as a `Date` or a `DOMRect` (D12, spec v1 section 8 rule 5).
4. It keeps a depth of at most 32 and arrays of at most 1,000 items.
5. It marks a cycle with the string `[cycle]`.
6. It drops functions and symbols.
7. It returns the value through `JSON.stringify`.

The deadline is the smaller of 45 s and the time left in the step. The step deadline is at most 30 s (Contract:4013), so 45 s never applies in practice.

The wrapper catches what the script throws. So an error from WebKit means that the function body did not parse, and nothing ran. A runtime exception comes back as a tagged reply of the wrapper. In the `page` world, page code can replace built-ins such as `JSON.stringify`. So the page controls a page-world result, as it controls all page text. The Swift filter below still applies.

The result (U4.6) is `ok` with exactly one `[read] kind=script` block (Contract:3164-3170). Swift builds the read in this order:

1. Sanitize the JSON text as a page string: `{` becomes `｛` and `<` becomes `‹` (`Logic/PageString.swift:6-8`, R4:279).
2. Mask each run of 12 to 19 digits, which can have one space or one dash between digits. Cards and Aadhaar numbers have this form. The mask is the contract marker `{{secret}}` (D13). The mask comes after the sanitize step, so the marker keeps its braces. I07 allows the marker in a page string (Contract:3119).
3. Split the text into lines of at most 300 units, on a Unicode scalar boundary. The split never cuts the marker.
4. When the lines hold more than 6,000 units, keep the head and the tail, each up to 3,000 units. `truncated` counts the units that Swift cut. Spec v1's 15,000 characters loses to the contract.

The errors (U4.7):

| Case | Status/reason |
|---|---|
| The function body does not parse: WebKit gives an error whose message starts with `SyntaxError`, and the wrapper gives no reply | `not_run/invalid_action`, detail `script_syntax` |
| The script throws, or its promise rejects | `outcome_unknown/script_error` |
| Any other WebKit error after the call started | `outcome_unknown/script_error` |
| No time left, or the deadline ends the wait | `outcome_unknown/deadline` |
| A main-frame commit ends the wait before the reply | `outcome_unknown/invalid_result`, detail `navigated` (D14). The rest of the batch is `after_navigation`. |

The contract does not allow `not_run/script_error` (Contract:1605). A script that never started is `not_run/invalid_action`.

A navigation that the script starts goes through the normal navigation policy and the stop rule (`after_navigation`) (U4.8). "The checkout path ban covers checkout routes." Review note RN2 shows that no ban exists for a navigation that a page or a script starts. The plan adds one that runs only while a script and its settle run. With it, a main-frame navigation of the active tab to a checkout route (`Logic/PolicyGate.swift:21-25`) is cancelled during that time. The action result is then `commit_blocked/cart_cta`, detail `checkout_route`.

No 7-day script audit log exists in this work (U4.9). The node 21 ledger stores each request with its script. Node 34 owns logs.

### 6.2 Statuses and reasons

| Case | Status/reason |
|---|---|
| The script returned | `ok` with one `[read] kind=script` block |
| Stage table refusal | `not_run/stage_not_allowed`, detail `script_stage` |
| Probe failure | `not_run/stage_not_allowed`, detail `probe_failed` |
| Focused secret field | `not_run/field_not_allowed`, detail `secret_focused` |
| A dialog is pending (U2) | `not_run/dialog_open` |
| Syntax error | `not_run/invalid_action`, detail `script_syntax` |
| Throw or rejection | `outcome_unknown/script_error` |
| Deadline | `outcome_unknown/deadline` |
| Commit before the reply | `outcome_unknown/invalid_result`, detail `navigated` |
| Checkout route during the script or its settle | `commit_blocked/cart_cta`, detail `checkout_route` |

Settle runs after an `ok` script, because the registry row has settle `auto` (Contract:1916). `settle: 'skip'` turns it off (`Logic/StepRunner.swift:223`). At most one `execute_js` goes into a batch, and it counts as one of the two reads (Contract:2007-2026).

### 6.3 Observation lines

```text
[read] index=0 kind=script chars=46
  text "｛\"price_inr\":194,\"in_stock\":true,\"sku\":\"W2LB\"}"
```

`}` stays as it is. Only `{` and `<` change (R4:279). The composer quotes each line (`Logic/ObservationComposer.swift:59`) and adds the block to the read budget of 8,000 units.

### 6.4 Threads and timing

- The probe uses `WebKitRuntime.run("probe")` (`WebKit/WebKitRuntime.swift:53-77`). It has the version check, the ref-base check and the commit and dialog watchers.
- The script uses the private `evaluate` with the scratch world or the page world (`WebKit/WebKitRuntime.swift:105-117`). It does not use the version probe or `__ky`. The call runs on the main thread inside `Deadline.wait`, from the runner queue.
- The probe deadline is the smaller of `readCallMs` (10 s) and the time left. The script gets the time that is left after the probe, capped at 45 s.
- A late reply after the deadline goes to the `OneShot` and Swift drops it (`Logic/Deadline.swift:31-42`).
- The checkout guard is a flag on the main thread. The runner sets it before the probe and clears it after settle.

### 6.5 Data shapes and touch points

```swift
public enum ScriptWorld: String, Equatable { case isolated, page }
public struct ProbeCall: Equatable { paymentHosts: [String] }
public struct ProbeReply: Codable, Equatable { stage: String; secretFocused: Bool }
public enum ScriptRun: Equatable { case returned(String), syntaxError, threw, navigated }
public protocol ScriptPort: AnyObject {
  func probe(_ call: ProbeCall, deadlineMs: Int) -> RuntimeReply<ProbeReply>
  func run(_ script: String, world: ScriptWorld, deadlineMs: Int) -> RuntimeReply<ScriptRun>
}
public enum ScriptGate { public static func check(stage: String, world: ScriptWorld, secretFocused: Bool) -> GateDecision }
public enum ScriptRead { public static func make(_ json: String) -> ActRead }
```

`ScriptGate` holds the stage table of section 6.1 as one lookup table, not a chain of conditions.

Swift:

- `Logic/ContractTypes.swift:15-42`. `ActionPayload` gets `script: String?` and `world: String?`. Both are optional, so `MirrorFixtureChecks` still decodes every fixture (`logic-checks/MirrorFixtureChecks.swift`). The golden `StepRequest` files need the fields, because `GoldenChecks` encodes the request from `ActionPayload` (`logic-checks/GoldenChecks.swift:17-26`).
- New `Logic/Scripts.swift`. The types above, the wrapper source and the normalizer source.
- `Logic/RuntimeBridgeTypes.swift`. Add `ProbeCall` and `ProbeReply` next to `ChoreCall` (`:410-420`).
- `Logic/Ports.swift:74-86`. `PageDriver` gets `beginCheckoutGuard()` and `endCheckoutGuard() -> Bool`.
- `Logic/StepRunner.swift`:
  - `init` gets `scripts: ScriptPort? = nil`. A nil port keeps `phase_unavailable`.
  - `act` gets the `execute_js` case (`:280-310`).
  - `perform` keeps the checkout guard around the script and its settle (`:212-269`).
- `WebKit/WebKitRuntime.swift`. Conform to `ScriptPort`. Keep one `kyaloon-scratch` world. Map the WebKit errors as in section 6.1.
- `WebKit/WebKitPageDriver.swift:170-177`. While the guard is on, cancel a main-frame navigation of the active tab to a checkout route, and record it.
- `WebKit/AgentBrowserController.swift:44-57`. Pass the runtime as `scripts`.

TypeScript:

- `src/agent/runtime/index.ts:9-19`, `:27`. Add `probe` to `__ky`.
- `src/agent/runtime/bridge.ts`. Add `ProbeCall` and `ProbeReply` next to `ChoreCall` (`:164-165`).
- New `src/agent/runtime/reader/probe.ts`. It uses `rememberPaymentHosts`, `readStage` and `isSecretField`.
- `node scripts/build-agent-runtime.mjs`. It writes `RuntimeSource.generated.swift` again. CI runs `--check` (`.github/workflows/agent-runtime.yml`).
- New `tests/runtime/probe.spec.ts`, on the existing pages `login-otp.html`, `cart-page.html`, `payment-frame.html` and `product.html`.
- `modules/agent-browser/golden/runtime/probe.cart.json`. `src/agent/runtime/bridge.test.ts` lists the runtime goldens and maps each call to a schema (`:8-13`, `:27-37`). Both lists get `probe`.
- Goldens through `logic-checks --write-golden`. The step pairs are `script-ok`, `script-error`, `script-stage` and `script-field`.
- `tests/runtime/act.spec.ts:593-600` stays. `__ky.act` never gets `execute_js`, so its `phase_unavailable` reply for `execute_js` is still true (`src/agent/runtime/act/index.ts:15-30`, `:39`).

### 6.6 Pass tests

Logic checks (new `logic-checks/ScriptChecks.swift`, with a `FakeScripts` port):

- "script: the stage table", one case per row and world.
- "script: a focused secret field refuses both worlds".
- "script: a probe failure is stage_not_allowed probe_failed and runs no script".
- "script: a syntax error is not_run invalid_action".
- "script: a throw is outcome_unknown script_error".
- "script: a script with no time left is outcome_unknown deadline".
- "script: world absent runs isolated".
- "script read: { and < are sanitized, and a 16-digit card with spaces becomes {{secret}}".
- "script read: a 20,000-unit result keeps the head and the tail within 6,000 units, and truncated counts the cut".
- "script read: no line is over 300 units, and no split cuts {{secret}}".
- "script: a checkout route during the script is commit_blocked cart_cta".

XCTest (new `Tests/AgentBrowserWebKitTests/ScriptTests.swift`):

- `testAnIsolatedScriptCannotSeeTheRuntimeOrPageGlobals`. `typeof __ky` and a page global are both `undefined`.
- `testAPageScriptSeesPageGlobals`.
- `testAPaymentStagePageRefusesTheScript`.
- `testADomNodeReturnDoesNotCrash`. It returns `document.body` and a `DOMRect`.
- `testACardNumberInTheResultIsMasked`.
- `testASyntaxErrorRunsNothing`.

Runtime (Playwright, `tests/runtime/probe.spec.ts`):

- `login-otp.html` with the OTP box focused gives `{stage: 'login', secret_focused: true}`.
- `cart-page.html` gives `{stage: 'cart', secret_focused: false}`.
- `payment-frame.html` gives `stage: 'payment'`.
- `product.html` with the search box focused gives `secret_focused: false`.

## 7. Decision table

| ID | Decision | Source or reason |
|---|---|---|
| S1 | No contract release. | Decisions 2026-10-23. The release 5 mirror holds every name. |
| S2 | Six actions stay at `phase_unavailable`. | Decisions 2026-10-23 |
| S3 | No `timeout` status. A side-effect action out of time is `outcome_unknown/deadline`. | Decisions 2026-10-23, Contract:2071 |
| S4 | Each gated action follows the `get_location` seam. | Decisions 2026-10-23 |
| S5 | Order U1, U2, U3, U4. | Decisions 2026-10-23. Smallest first, and U4 reads the active tab. |
| U1.1 | Three scheme classes. | Decisions 2026-10-23, spec v1 section 7 |
| U1.2 | The rule applies to every frame and to popups. | Payment gateways use iframes. |
| U1.3 | Agent mode: cancel, event `blocked`, no result change. | Prompt rule 6. The action cannot know which navigation it caused. |
| U1.4 | User mode: cancel, `opening`, `UIApplication.open`, then `opened` or `no_app`. | Decisions 2026-10-23 |
| U1.5 | No `canOpenURL` and no `LSApplicationQueriesSchemes`. | `open` needs neither. |
| U1.6 | The node 21 ledger is the journal. No extra write. | Assumption for the owner (O1) |
| U1.7 | Type `onExternalApp`, log it in the lab, keep the UPI copy static. | Decisions 2026-10-23 |
| U2.1 | One pending dialog per tab, handled by `DialogRouter`. | WebKit blocks the tab until the handler runs. |
| U2.2 | A held dialog ends the wait. The opener is `ok`. The rest is `after_dialog`. | The dialog is page evidence. RN3 limits it to actions with no read kind. |
| U2.3 | The dialog page comes from Swift with no runtime call. Page actions are `dialog_open`. | Page JavaScript cannot run. I06. |
| U2.4 | The answer table. `answer_dialog` is `ok` with settle `none`. | R4 registry |
| U2.5 | The lifetime ends on answer, navigation, close, `clearTask` or 120 s. The default applies. No watchdog time. | Decisions 2026-10-23 |
| U2.6 | User mode shows a native alert. | A held handler would freeze the page for the user. |
| U2.7 | No order gate. | Owner 2026-10-10 (R4:24). Open item O4. |
| U2.8 | No `beforeunload`. | No public iOS delegate call |
| U2.9 | Background dialogs follow U2.5. Only the active dialog shows. | Decisions 2026-10-23 |
| U3.1 | Popups use the configuration that WebKit passes. Both delegates are set. Popups are allowed to open automatically. | `window.opener`, and synthetic clicks |
| U3.2 | The popup URL goes through the scheme rule in both modes. In agent mode it also needs a host in scope or a payment host, with no checkout-route refusal. A refused popup sends `onNavBlocked`. | Decisions 2026-10-23, amended the same day for RN1. |
| U3.3 | Three tabs. A popup at the limit is refused with `tab_limit`. | A replace loses `window.opener`. |
| U3.4 | `new_tab` forms, `tab_limit`, 30 s. | R4 wins over spec v1's 5 s. |
| U3.5 | `close_tab` rules and `window.close()`. | Decisions 2026-10-23 |
| U3.6 | The `list_tabs` line format. | R4:289 |
| U3.7 | The counter rises on switch and close. Commit watchers fire only for the active tab. | Stale refs, and a fresh version probe |
| U3.8 | A dead popup tab closes. | A rebuild cannot restore `window.opener`. |
| U3.9 | Popups open in user mode too. | Payment popups open while the user pays. |
| U4.1 | `world` absent is `isolated`. Scratch world or page world, never `kyaloon-agent`. | Owner 2026-10-05, R4:64 |
| U4.2 | The script is a function body. | `callAsyncJavaScript` semantics |
| U4.3 | The stage table and the secret-field rule. | Owner option B, Notion page 2026-10-13. O2, O3. |
| U4.4 | `__ky.probe`. It fails closed. | Swift has no fresh stage before an action. |
| U4.5 | The normalizer and a 45 s deadline capped by the step. | Spec v1 section 8 |
| U4.6 | One `[read] kind=script` block. Sanitize, mask, then cut to 300 and 6,000 units. | Contract caps win over spec v1. |
| U4.7 | Syntax error is `invalid_action`. Throw is `script_error`. | Contract:1605 |
| U4.8 | Script navigations follow the normal policy and the stop rule. | Decisions 2026-10-23. RN2. |
| U4.9 | No script audit log. | The node 21 ledger. Node 34. |
| D1 | The driver is each tab's `uiDelegate` and passes panel calls to `DialogRouter`. | One `uiDelegate` per web view. U3 adds tab calls to it. |
| D2 | `execute_js` counts as a page action for U2.3. | The probe and the script need the blocked page thread. |
| D3 | `readChore` refuses at once while a dialog is pending. | The chore read would wait 10 s for a blocked page. |
| D4 | A prompt accepted with no text and no default gets `""`. | A browser returns the empty field value. |
| D5 | The dialog page shows the last stage of the active document, else `unknown`. | U2.3 says "the last known stage". The document scope stops a stale stage. |
| D6 | `about:` and `blob:` popups skip the scope rule. | They have no host. |
| D7 | In agent mode with no configured task, every `https` popup is refused. | No scope to check against |
| D8 | A popup opened during an action gives `after_new_tab` to the rest. | The active tab changed. The contract has the reason. |
| D9 | A tab with no host shows `host=none`. | R4:289 has no form for a missing host. |
| D10 | `documentCounter` returns the number of the active document. | A background commit must not cut a call on the active tab (`WebKit/WebKitRuntime.swift:68`). |
| D11 | Only tabs that `createWebViewWith` made close on death. | `new_tab` tabs have no opener, so a rebuild loses nothing. |
| D12 | The normalizer cuts node text at 300 units and calls `toJSON`. | A `DOMRect` has no own keys. Spec v1 section 8 rule 5. |
| D13 | A masked digit run becomes `{{secret}}`. | The contract marker, which I07 allows |
| D14 | A commit before the script reply is `outcome_unknown/invalid_result`. | I06 needs a read for `ok`, and the script may have run. |

## 8. Open items for the owner

- **O1. The journal (U1.6).** This spec reads "save the journal first" as "the node 21 ledger already saved it". The ledger commits the receipt before a step and the frame before a send (`src/agent/client/agentClient.ts:762-763`, `:423`, `:429`). The hand-off runs in user mode, when no action of a step runs. If "the journal" means another record, such as a note that the user is in a UPI app, the hand-off needs a Swift-to-TypeScript call before `UIApplication.open`. `decidePolicyFor` is the async variant (`WebKit/WebKitPageDriver.swift:170`), so it can wait for an answer.
- **O2. The script stage rule against R4:39.** R4:39 (2026-10-10) says "Order gates, stage blocks for scripts, and network blocks: none in the alpha (owner)." Option B (2026-10-05) blocks scripts on `login` and `payment`, and page scripts on checkout stages (`docs/superpowers/plans/2026-10-05-node-12-phase-a-agent-browser-v2.md:31`). The Notion node 12 page of 2026-10-13 repeats option B and is the newest owner text. So this spec builds option B. The owner confirms, or tells us to drop the stage table.
- **O3. `unknown` in the cart row (U4.3).** A page with stage `unknown` allows only `isolated` scripts. This is a safety default, because stage detection can miss a checkout page. The owner can move `unknown` to the row where both worlds run.
- **O4. No order gate (U2.7).** `answer_dialog accept: true` always runs. A "Place order?" confirm that the model accepts places the order. Prompt rule 6 is the only control (kyaloonAI `src/buying/prompt.ts:12`). Node 18 adds `commit_blocked/order_dialog`. The owner confirms this risk for the friends-and-family alpha.
- **O5. Worker follow-ups (no contract change).**
  - The tool text must say that the `execute_js` script is a function body that ends in `return …`. Today the Worker builds one generic line per registry row and the batch rules, with no such text (kyaloonAI `src/buying/tools.ts:110`, `:134-135`).
  - The prompt has no text about `[dialog]`, `answer_dialog`, popups, `after_new_tab`, `list_tabs` or `world`.

## 9. Review notes

These are facts in the code at `c310400` that a decision does not cover or that break the text of a decision. The decision text above stays as it is.

- **RN1. Payment popups and the scope rule (U3.2, U3.9).** `TaskScope.allows` checks only the `scopeHosts` of the task targets (`Logic/PolicyGate.swift:8-17`). The contract scope is the same union (Contract:2037-2040). Spec v1 section 7 put "the payment-provider list" into the scope, and the code does not. `checkNavigate` also refuses a checkout route (`Logic/PolicyGate.swift:66-68`), and a payment popup path often holds `checkout`, as in `/v1/checkout/public`. So U3.2 refuses a Razorpay or PayU popup in both modes, and U3.9 ("payment popups open while the user pays") fails for those hosts. A main-frame page navigation to the same host goes through today, because `decidePolicyFor` checks only the scheme (`WebKit/WebKitPageDriver.swift:170-177`). A possible fix for the owner is to let `PopupGate` accept a host that passes `SitePolicy.isPaymentHost` (`Logic/PolicyGate.swift:37-40`), and to skip the checkout-route refusal for popups. That fix is one function and its checks. **Resolved 2026-10-23:** U3.2 is amended (section 5, popups). User mode uses the scheme rule only. Agent mode accepts a scope host or a payment host, with no checkout-route refusal.
- **RN2. No checkout ban for page navigations (U4.8).** U4.8 says "the checkout path ban covers checkout routes". The ban exists only in `PolicyGate.checkNavigate`, which runs for model `navigate` and `new_tab` (`Logic/PolicyGate.swift:66-68`, `Logic/StepRunner.swift:281-287`). `decidePolicyFor` has no checkout check (`WebKit/WebKitPageDriver.swift:170-177`). So a script that sets `location = '/checkout'` loads checkout today. The plan adds a guard that runs only while a script and its settle run (section 6.1). The owner can drop that task if a script-made checkout load is acceptable.
- **RN3. `ok` for an interrupted read (U2.2).** I06 needs exactly one `[read]` block for each `ok` result whose action has a read kind (Contract:3162-3170). A read action that a dialog interrupts has no read. An `ok` result would fail I06, and `buildResultFrame` would turn the whole step into `outcome_unknown/invalid_result` (`src/agent/client/results.ts:131-144`, `:204-206`). The plan returns `not_run/dialog_open` for such an action. A read has no side effect, so "not run" and "cut off" mean the same to the model. U2.2 holds for every action with no read kind.
- **RN4. The document counter and background tabs (U3.7).** `WebKitRuntime.run` returns `.invalid` when the counter changes during a call (`WebKit/WebKitRuntime.swift:68`). The counter is per driver (`WebKit/WebKitPageDriver.swift:17`, `:148-151`). With popups, a commit in a background tab would cut a call on the active tab. D10 fixes this and keeps the text of U3.7.
- **RN5. The secret detector covers seven classes (U4.3, U4.4).** U4.3 names five classes. U4.4 says that the probe uses the existing detector, and `isSecretField` also covers `pan` and `aadhaar` (`src/agent/runtime/reader/fields.ts:23`, `:151-153`). So a focused PAN or Aadhaar field also refuses a script. The plan keeps the existing detector.
- **RN6. The page-host rule of spec v1.** Spec v1 section 8 rule 1 needed the page host in scope before a script. The decisions do not have that rule, and this spec does not add it.

Corrections to the explorer reports of 2026-10-23:

- The ledger sets `journal_mode = WAL` at `src/agent/client/ledger.ts:146` and `synchronous = FULL` at `:147`.
- `handleDelivery` starts at `src/agent/client/agentClient.ts:734`, not 712.
- `PHASE_B_TYPES` is `src/agent/runtime/act/index.ts:15-30`, and the `phase_unavailable` reply is `:39`.
- `readSignals` is `src/agent/runtime/reader/signals.ts:38-53`.
- The Swift echo also needs the `new_tab` change, not only `fake-native.ts` (section 5.2).
- `tests/runtime/act.spec.ts:593-600` does not need a change (section 6.5).

## 10. Review amendments (2026-10-23)

An independent review read this spec and the plan against the code at `c310400`. It found no blocker. The amendments below change sections 4 to 6. Where an amendment and an earlier section disagree, the amendment wins. Each builder applies the amendments that name its unit.

### Global rule

- **A0.** Never call `DispatchQueue.main.sync` while the runner lock or `documentLock` is held. Run `endAll()` and every other main-thread call after the lock is released. Keep a held-dialog flag under `documentLock` (set and cleared on main), so an off-main reader never needs `main.sync`.

### U2. Dialogs

- **A1.** A dialog that opens before the action reaches the page gives `not_run/dialog_open`, not `ok`. This covers a dialog during the version probe (`WebKitRuntime.swift:58-63`) and a dialog that opens after the watcher fired but before the `main.async` block calls `__callAsyncJavaScript` (`:105-114`). In that block, skip the call when the target tab holds a dialog, and map it to `.notSent(detail: "dialog_open")`.
- **A2.** The `ok` override of U2.2 applies only when the runtime call ended with no reply. A `.value` reply keeps its own status, and only the stop (`after_dialog` for later actions) is added. An action whose `ok` means that a read or a condition held (every row with a read kind, plus `wait_for`, `scroll` and `scroll_to_text`) gets `not_run/dialog_open` instead of `ok`. RN3 is part of this rule.
- **A3.** A navigation that Swift starts (`navigate`, `go_back`, `go_forward`, `reload`, `loadUrl`) first ends a held dialog of its target tab with the default answer, then starts the load. Reason: the web content process sits in the dialog call, so a load can wait until the deadline. Add an XCTest that runs `navigate` while a `confirm` is held.
- **A4.** A dialog in a tab that is not active is answered at once with the default, in agent mode. In user mode it shows as the native alert. Reason: a popup shares the web content process of its opener, so a held background dialog can freeze the active tab. Add an XCTest with an `alert()` in the opener while the popup is active.
- **A5.** A web content process termination ends a held dialog of that tab (`webViewWebContentProcessDidTerminate`, `WebKitPageDriver.swift:155-168`).
- **A6.** The user-mode alert closes on every end path of its dialog and on the change to agent mode. Each alert action carries the token of one dialog, and a tap on a stale token does nothing. Build the presenter closure after `bridge` exists (`AgentBrowserController.swift:58`). Test the alert through the presenter closure, not through a bare `UIWindow`.
- **A7.** A budget fallback never replaces the dialog content line: with a held dialog the content stays `[content] unavailable reason=dialog_open` (Contract:3157). Add a golden for `[get_text, click]` where the click opens a `confirm`: the dialog page keeps the `get_text` read block (I06), and the click gets `ok` with the stop.

### U3. Tabs and popups

- **A8.** A dead popup tab closes with no URL gate: call `recoverActiveTab` first for a popup, before the `lastCommittedGetURL()` and `TabRecovery.mayReload` checks (`StepRunner.swift:442-449`, `Recovery.swift:14-22`). Reset `silentSinceMs` on `.closed`. Add a logic check with a payment-host popup on a POST page.
- **A9.** Set `preferences.javaScriptCanOpenWindowsAutomatically` before the first `makeWebView()` call (`WebKitPageDriver.swift:32`), because a web view copies its configuration when it is made.
- **A10.** A tab close calls `finish(.failed)` on each `pending` entry of that tab, as `:100-103` does.
- **A11.** The `main.async` block of `evaluate` checks that the active document number still equals the number at the version check. If a popup or a tab switch changed it, the call is not sent (`.invalid`).
- **A12.** The check "switch_tab and close_tab raise the document counter" must run against the real driver: add an XCTest for D10. The logic check on `FakeTabs` stays, but it does not count as the proof.

### U4. execute_js

- **A13.** A script that a dialog cuts off returns `outcome_unknown/script_error` with detail `dialog_open`, and later actions return `not_run/after_dialog`. Reason: `execute_js` has a side effect, so "not run" would let the model run it again. `invalid_result` is not used, because the client already uses it for a reply that fails the contract (`results.ts:131-144`). Add a golden and check that `nativeGolden.test.ts` accepts it.
- **A14.** The checkout guard (RN2) also covers a `window.open` that the script starts while it runs. Clear the guard with `defer`, so an early refusal cannot leave it on. The guard does nothing in user mode.
- **A15.** Script read details: a script with no `return` gives one `[read] kind=script` block with zero lines (if the contract refuses an empty block, give one line `undefined` and say so in the PR). Cut the head and the tail at whole lines, so a cut never splits a `{{secret}}` mask (I07). Put a newline after the model script inside the wrapper, so a final `//` comment cannot hide the closing brace.
- **A16.** Masking replaces D13: mask a run of 13 to 19 digits (spaces or dashes allowed) only when it passes the Luhn check (card numbers), and a run of 12 digits only when it passes the Verhoeff check (Aadhaar). Reason: a plain digit-length rule also masks 13-digit millisecond times and 12-digit phone numbers that start with 91.
- **A17.** The runtime golden lists change with the probe: `RuntimeBridgeChecks.swift:8-11` and `bridge.test.ts:27-37` assert exactly seven goldens. Add the probe golden to both lists, and write it with the same generator as the other runtime goldens (find it before the task, and say in the PR if it had to be written by hand).

### Plan fixes

- **A18.** Lab step 3 of U2 expects `after_dialog`, but the lab form sends one action. Send a two-action step from the lab Worker (`npm run lab:worker`, command `step`), or drop the `after_dialog` expectation from that lab step and keep it in the logic checks.

## 11. Build changes (2026-10-23)

The build on branch `abhay/node-12-alpha-build` follows sections 3 to 6 and 10, with these changes. An independent review of the built branch found one major and seven minor defects. The fix round added the items marked "review".

- **Start acknowledgement (review).** `__ky.act` posts its `start_id` to the `kyActStart` handler of the `kyaloon-agent` world before it dispatches any event. A page script cannot post to that handler. A dialog that cuts an act with no start acknowledgement gives `not_run/dialog_open`. An act with a start acknowledgement keeps U2.2 and A2.
- **Late start (review).** Each act call carries `not_after`, the send time plus 1,000 ms (`RuntimeSettings.bridgeMarginMs`). An act that starts later runs nothing and returns `not_run/not_sent/late_start`. The runner maps that to `not_run/dialog_open` when a dialog is held, else to `not_run/unstable`. Reason: after an answer, a second dialog can queue a click that would run one step later.
- **Loads that Swift starts (review).** A dialog that opens during the wait ends the wait at once: `ok/load_incomplete`, then `after_dialog`.
- **Probe binding (review).** The probe returns `location.href`. The script wrapper runs nothing when the page moved after the probe, and the runner gives `not_run/stage_not_allowed` with detail `document_changed`. The focus probe follows a same-origin iframe, and `fields.ts` finds fields by tag name, because an input from another realm fails `instanceof`.
- **Card mask (review).** When a digit run fails Luhn, each 13 to 19 digit prefix that ends at a separator is tested, so `4111 1111 1111 1111 12/26` is masked.
- **User-mode alert (review).** `present` fails when the top controller is being dismissed or has no window. A hidden window probe view and the end of a dismissal start the alert again.
- **Silence count (review).** The dead-tab silence count starts again for each new active document.
- **Smaller types.** `DialogEnd` collapsed to what the code reads. `NavBlockReason.targetUnknown` is gone. The TS fake imports `actionEcho`. One `onMain` helper.
- **Tabs.** One active-document number under `documentLock` replaces a number per tab (same effect as D10). A popup record holds a weak reference to its opener. `window.open('')` opens a blank tab. An action that opens a popup gets no settle.
- **Scripts.** `ScriptPort.run` takes the document number that the probe saw. A value deeper than 32 levels becomes `"[depth]"`. A syntax error gives `not_run/invalid_action` with detail `script_syntax`. A navigation before the reply gives `outcome_unknown/invalid_result` with detail `navigated`, the same as a page act (`StepRunner.swift:356` at `c310400`). A block with zero lines is valid.

Known gaps:

- A dialog can queue an `execute_js` script, and the script then runs after the answer. The runner reports it as `outcome_unknown/script_error` with detail `dialog_open`, so the model observes before it acts again. Scripts have no `not_after`.
- Every XCTest compiles, and none has run, because the team simulator `kyaloon-verify` is missing on the build Mac. Three WebKit facts depend on that run: the order of the start message and the dialog panel call, the popup blocker on synthetic clicks, and the `SyntaxError` message form.
