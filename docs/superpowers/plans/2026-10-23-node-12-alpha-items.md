# Node 12 Alpha Items Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Review amendments:** spec section 10 (A0 to A18) changes U2 to U4. Before you start a unit, read every amendment that names it, and build the amendment where it differs from a task below.

**Goal:** Turn on the four node 12 alpha items in the agent browser: the UPI app hand-off, JS dialogs with `answer_dialog`, popups and tabs, and `execute_js` with `world`.

**Architecture:** Each gated action gets a port protocol in `AgentBrowserLogic`, a WebKit implementation in `AgentBrowserWebKit`, and an optional argument of `StepRunner.init`, as `get_location` has. Pure rules (scheme classes, dialog answers, tab rules, the script stage table, the script read filter) live in `AgentBrowserLogic`, so `swift run logic-checks` covers them on macOS. WebKit behavior gets XCTest on the `kyaloon-verify` simulator. The contract does not change.

**Tech Stack:** Swift 6 toolchain in Swift 5 mode, WebKit, UIKit, Expo modules, TypeScript (strict), esbuild, vitest, `@playwright/test` (WebKit).

**Spec:** `docs/superpowers/specs/2026-10-23-node-12-alpha-items-design.md` (this branch). Section numbers below point into it.

## Global constraints

- Work only in `/Users/abhaygodara/Documents/Projects/kyaloon-app/.worktrees/abhay/node-12-alpha-items`, branch `abhay/node-12-alpha-items`. The Bash cwd resets between calls, so prefix every git command with `git -C <worktree>`. Run `git -C <worktree> branch --show-current` before each commit.
- In this plan, `$W` is the worktree path and `$CORE` is `$W/modules/agent-browser/ios/Core`.
- Never edit `src/agent/contracts/`. Every status, reason, read kind and signal name comes from it.
- No code comment in TypeScript or Swift. The pre-commit hook runs the comment linters. Never use `--no-verify`. If the hook stops a commit, run the `--fix` command that it prints and stage the files again.
- No action returns `timeout` in this work. A side-effect action out of time returns `outcome_unknown/deadline`.
- Every wait uses a GCD timer. WebKit calls run on the main thread. The runner never runs on the main thread, and nothing blocks the main thread on the runner.
- Use only the `kyaloon-verify` simulator (UDID `51688648-F37E-4CF0-983D-B4271BBB4765`). Never run `xcrun simctl create`. If the simulator is missing, stop and ask the owner.
- A new golden file comes from `swift run logic-checks --write-golden`. Read each new or changed golden before you stage it. Then stage it.
- After a change under `src/agent/runtime/`, run `npm run build:runtime` and commit `RuntimeSource.generated.swift` in the same commit.
- Docs and commit messages use ASD-STE100 Simplified Technical English.

## The full check set

Run these commands from `$W` at the end of each unit. All must pass.

```bash
npm run typecheck
npm test
(cd modules/agent-browser/ios/Core && swift run logic-checks)
git diff --exit-code modules/agent-browser/golden
node scripts/build-agent-runtime.mjs --check
npm run test:runtime
xcrun simctl list devices | grep -q '51688648-F37E-4CF0-983D-B4271BBB4765) (Booted)' || xcrun simctl boot kyaloon-verify
xcrun simctl bootstatus kyaloon-verify -b
(cd modules/agent-browser/ios/Core && xcodebuild test -scheme AgentBrowserCore-Package -destination "platform=iOS Simulator,id=51688648-F37E-4CF0-983D-B4271BBB4765" -retry-tests-on-failure -test-iterations 2 -quiet)
```

- The `xcodebuild` line uses the destination form of CI (`.github/workflows/agent-browser.yml:32-37`) with the UDID of `kyaloon-verify` (repo `CLAUDE.md`, section "Simulator").
- `node scripts/build-agent-runtime.mjs --check` and `npm run test:runtime` are needed only when the unit changes `src/agent/runtime/` or `tests/runtime/`. In this plan only U4 does. They are cheap, so run them in every unit.
- The `git diff` line passes when every golden that `logic-checks` writes is staged and current.
- To run one XCTest class during a task, add `-only-testing:AgentBrowserWebKitTests/<Class>` to the `xcodebuild` line.

## File map

| Path (`Logic/` = `$CORE/Sources/AgentBrowserLogic/`, `WebKit/` = `$CORE/Sources/AgentBrowserWebKit/`) | Unit | Change |
|---|---|---|
| `Logic/NavigationRule.swift` | U1 | Scheme classes |
| `Logic/ExternalApp.swift` | U1 | New: opener port, event, hand-off rule |
| `WebKit/SystemAppOpener.swift` | U1 | New: `UIApplication.shared.open` |
| `Logic/Dialogs.swift` | U2 | New: dialog model, answer rule, `DialogPort` |
| `WebKit/DialogRouter.swift` | U2 | New: held handlers, lifetime timers, user-mode alert |
| `Logic/Tabs.swift` | U3 | New: `TabPort`, `TabRule`, `PopupGate`, `RebuildOutcome` |
| `Logic/Scripts.swift` | U4 | New: `ScriptPort`, `ScriptGate`, `ScriptRead`, wrapper source |
| `Logic/{StepRunner,Ports,ContractTypes,ObservationComposer,RuntimeBridgeTypes}.swift` | U2 to U4 | Changed |
| `WebKit/{WebKitPageDriver,WebKitRuntime,AgentBrowserController}.swift` | U1 to U4 | Changed |
| `modules/agent-browser/ios/AgentBrowserModule.swift` | U1, U3 | Events `onExternalApp`, `onNavBlocked` |
| `$CORE/Sources/logic-checks/{DialogChecks,TabChecks,ScriptChecks}.swift` | U2 to U4 | New check files, registered in `main.swift` |
| `$CORE/Sources/logic-checks/{PolicyChecks,StepRunnerChecks,Fakes,GoldenChecks,ObservationComposerChecks,RuntimeBridgeChecks,main}.swift` | U1 to U4 | Changed |
| `$CORE/Tests/AgentBrowserWebKitTests/{ExternalAppTests,DialogRouterTests,TabTests,ScriptTests}.swift` | U1 to U4 | New |
| `modules/agent-browser/index.ts`, `app/(dev)/browser-lab.tsx`, `src/agent/browser/lab.ts` | U1, U3 | Typed events and lab log |
| `src/agent/browser/composerGolden.test.ts`, `src/components/agent/agent-ui-hand-back.test.ts` | U2 | New cases |
| `src/agent/client/testing/fake-native.ts` | U3 | Echo `new_tab.target_id` |
| `src/agent/runtime/{index,bridge}.ts`, `src/agent/runtime/reader/probe.ts`, `tests/runtime/probe.spec.ts` | U4 | The stage probe |
| `modules/agent-browser/golden/**` | U2 to U4 | New goldens |

---

### Task 0: Preconditions and baseline

- [ ] **Step 1: Check the branch.** Run: `git -C $W branch --show-current`. Expected: `abhay/node-12-alpha-items`.
- [ ] **Step 2: Install.** Run: `cd $W && npm install && grep -c '"node_modules/@rolldown/binding-' package-lock.json`. Expected: `15`. `npm install` also installs the hook.
- [ ] **Step 3: Baseline.** Run the full check set. Expected: PASS. A failure here is not caused by this work. Stop and report it.

## Unit U1. UPI app hand-off (spec section 3)

### Task U1.1: Scheme classes

**Files:** `Logic/NavigationRule.swift`, `logic-checks/PolicyChecks.swift`

- [ ] **Change.** Add `SchemeClass { web, paymentApp, refused }`, `paymentAppSchemes` (`upi`, `tez`, `phonepe`, `paytmmp`, `credpay`, `bhim`) and `classify(scheme:)`, case-insensitive. `allows(scheme:isFormResubmission:)` returns true only for `.web` and no form resubmission.
- [ ] **Check.** Add these logic checks next to `PolicyChecks.swift:86-90`:
  - "navigation: each payment-app scheme is the payment-app class", for the six schemes in lower and upper case.
  - "navigation: https, about and blob are the web class".
  - "navigation: tel, mailto, itms-apps, http and no scheme are refused".
  The five existing checks stay as they are.
- [ ] **Run.** `cd $CORE && swift run logic-checks`. Expected: PASS. Before the change, the new checks fail to compile.

### Task U1.2: The hand-off rule

**Files:** new `Logic/ExternalApp.swift`, `logic-checks/PolicyChecks.swift`

- [ ] **Change.** Add `ExternalAppOutcome` (`blocked`, `opening`, `opened`, `no_app`), `ExternalAppEvent { scheme, mode, outcome }`, `protocol ExternalAppOpener { func open(_ url: URL, completion: @escaping (Bool) -> Void) }`, and `ExternalAppHandoff.run(url:scheme:mode:opener:send:)`. In agent mode it sends `blocked` and never calls the opener. In user mode it sends `opening`, calls the opener once, then sends `opened` or `no_app` from the Bool.
- [ ] **Check.** Logic checks with a recording fake opener:
  - "hand-off: agent mode blocks and never opens".
  - "hand-off: user mode sends opening, then opened when the opener returns true".
  - "hand-off: user mode sends no_app when the opener returns false".
  - "hand-off: the event carries the lowercased scheme and no URL".
- [ ] **Run.** `cd $CORE && swift run logic-checks`. Expected: PASS.

### Task U1.3: WebKit wiring and events

**Files:** new `WebKit/SystemAppOpener.swift`, `WebKit/WebKitPageDriver.swift`, `WebKit/AgentBrowserController.swift`, `modules/agent-browser/ios/AgentBrowserModule.swift`, new `$CORE/Tests/AgentBrowserWebKitTests/ExternalAppTests.swift`

- [ ] **Change.**
  - `SystemAppOpener` calls `UIApplication.shared.open(url, options: [:], completionHandler:)` on the main thread.
  - `WebKitPageDriver.init` takes `opener: ExternalAppOpener`, `mode: ModeState` and `onExternalApp: (ExternalAppEvent) -> Void`. Give them defaults so the existing tests still build.
  - In `decidePolicyFor` (`WebKitPageDriver.swift:170-177`), classify the scheme before any frame check. A payment app runs `ExternalAppHandoff.run` and returns `.cancel`. The rule covers every frame.
  - `AgentBrowserController` passes `mode`, `SystemAppOpener()` and a sink that calls a new static `externalAppListener` on the main queue (`AgentBrowserController.swift:13-14`, `:41`).
  - `AgentBrowserModule` adds `onExternalApp` to `Events` (`AgentBrowserModule.swift:9`) and sends `{scheme, mode, outcome}` from `OnCreate`.
- [ ] **Check.** XCTest in `ExternalAppTests` with a stub opener and a `loadHTMLString` page whose link the test clicks with `evaluateJavaScript`:
  - `testAPaymentAppLinkInAgentModeNeverCallsTheOpener`.
  - `testAPaymentAppLinkInUserModeCallsTheOpenerOnce`.
  - `testAMissingAppSendsNoApp`.
  - `testAPaymentAppLinkInASubframeIsHandedOff`.
  - `testATelLinkIsCancelledAndOpensNothing`.
- [ ] **Run.** The `xcodebuild` line of the full check set with `-only-testing:AgentBrowserWebKitTests/ExternalAppTests`. Expected: PASS.

### Task U1.4: TypeScript event and lab log

**Files:** `modules/agent-browser/index.ts`, `src/agent/browser/lab.ts`, `src/agent/browser/lab.test.ts`, `app/(dev)/browser-lab.tsx`

- [ ] **Change.**
  - Export `ExternalAppEvent { scheme: string; mode: 'agent' | 'user'; outcome: 'blocked' | 'opening' | 'opened' | 'no_app' }`.
  - Add the `addListener('onExternalApp', …)` overload (`index.ts:5-9`).
  - Add `describeExternalApp(event): string` to `lab.ts`.
  - Subscribe in `browser-lab.tsx:59-69` and write the line to the lab output. Remove the subscription in the cleanup.
- [ ] **Check.** A vitest in `lab.test.ts`: "describeExternalApp names the scheme, the mode and the outcome, and no URL".
- [ ] **Run.** `cd $W && npm run typecheck && npm test -- src/agent/browser/lab.test.ts`. Expected: PASS.

### U1 close

- [ ] **Full check set.** Expected: PASS. No golden changes.
- [ ] **Commit.**
  ```bash
  git -C $W branch --show-current
  git -C $W add -A
  git -C $W commit -m "feat(agent-browser): hand off UPI app links in user mode" -m "A payment-app scheme opens the app in user mode and is blocked in agent mode. The browser sends onExternalApp for each case." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

## Unit U2. JS dialogs and answer_dialog (spec section 4)

### Task U2.1: The dialog model

**Files:** new `Logic/Dialogs.swift`, new `logic-checks/DialogChecks.swift`, `logic-checks/main.swift`

- [ ] **Change.** Add `DialogKind`, `DialogFacts`, `DialogReply`, `DialogRule.lifetimeMs = 120_000`, `DialogRule.reply(to:accept:text:)`, `DialogRule.fallback(for:)` and `DialogPort` (spec 4.5). `reply` follows the answer table of spec 4.1 and returns nil for `text` on an alert or a confirm. Register `dialogChecks(checker)` in `main.swift` before `goldenChecks`.
- [ ] **Check.** Logic checks:
  - "dialog: each row of the answer table gives its handler reply", one check per row.
  - "dialog: a prompt accepted with no text and no default gets an empty string".
  - "dialog: text on an alert or a confirm is no reply".
  - "dialog: the fallback is dismiss, false and null".
- [ ] **Run.** `cd $CORE && swift run logic-checks`. Expected: PASS.

### Task U2.2: The dialog page

**Files:** `Logic/ContractTypes.swift`, `Logic/ObservationComposer.swift`, `logic-checks/ObservationComposerChecks.swift`, `logic-checks/GoldenChecks.swift`, `src/agent/browser/composerGolden.test.ts`, new `modules/agent-browser/golden/PageSnapshot.dialog-confirm.json`

- [ ] **Change.**
  - `Signals` gets `dialogOpen: Bool?` (`ContractTypes.swift:77-88`).
  - `ObservationComposer.compose` takes `dialog: DialogFacts? = nil`.
  - The dialog line is `[dialog] kind=<kind> text=<STR>` plus ` default=<STR>` for a prompt with a default. Both strings go through `PageString.sanitize`, then `PageString.cap(units: 500)`, then `PageString.quote`.
  - `Draft` keeps the line in its own field, after `[page]` and before `sections`. `budgetFallback` keeps it.
  - `Draft.fallback` returns nil for `dialog_open`.
  - `signalsLine` adds `dialog_open` last.
- [ ] **Check.**
  - Composer checks: "composer: a dialog page has [dialog] after [page], [content] unavailable reason=dialog_open and dialog_open=true", "composer: a dialog page has no fallback", "composer: a 600-unit dialog text is cut to 500 units", "composer: a budget fallback keeps the dialog line".
  - `GoldenChecks` writes `PageSnapshot.dialog-confirm.json` with stage `cart` and a confirm.
  - `composerGolden.test.ts` gets the case "renders the dialog page byte for byte as renderObservation does". It parses the golden as `PageSnapshot` and compares `renderObservation(parseObservation(text).value)` with the text.
- [ ] **Run.** `cd $CORE && swift run logic-checks --write-golden && swift run logic-checks`, then `cd $W && npm test -- src/agent/browser`. Read the new golden, then stage it. Expected: PASS. `nativeGolden.test.ts` runs I06 on the new file with no change.

### Task U2.3: The step runner with dialogs

**Files:** `Logic/StepRunner.swift`, `logic-checks/Fakes.swift`, `logic-checks/DialogChecks.swift`, `logic-checks/StepRunnerChecks.swift`, `logic-checks/GoldenChecks.swift`, new goldens `StepRequest.{answer-dialog,no-dialog,after-dialog}.json` and `StepReply.{answer-dialog,no-dialog,after-dialog}.json`

- [ ] **Change.** Spec 4.1, 4.2 and 4.5.
  - `init` gets `dialogs: DialogPort? = nil`. `Fixture.runner` passes it through.
  - `Stop.afterDialog` is `not_run/after_dialog`.
  - Before a page action or `execute_js`, a pending dialog gives `not_run/dialog_open` with no runtime call.
  - The `answer_dialog` case gives `phase_unavailable` with no port, `no_dialog` with no dialog, `invalid_action` for a nil reply, and `no_dialog` when `answerActive` returns false. Otherwise it gives `ok`.
  - After each runtime call in `pageAct` and in `settle`, a pending dialog makes the action `ok` (no read kind) or `not_run/dialog_open` (read kind). The stop is then `afterDialog`, and settle does not run. The stop rule checks the dialog first.
  - `page` composes the dialog page with no runtime call. It checks the port again after an observe that did not return a value.
  - The runner keeps `lastStage` per document from `observe`, `before.stage` and `SettleOutcome.stage`. The dialog page uses it.
  - `call` keeps `silentSinceMs` nil while a dialog is pending. `tabIsDead` returns false then. `deadTab` never rebuilds a tab with a pending dialog.
  - `clear` calls `endAll`.
  - `readChore` throws `noRuntime` at once while a dialog is pending.
  - `FakeDialogs` in `Fakes.swift` records answers. A test hook can open a dialog during a runtime call.
  - In the phase loop at `StepRunnerChecks.swift:698`, remove `answer_dialog` from the list.
- [ ] **Check.** Logic checks in `DialogChecks.swift`, as listed in spec 4.6. Goldens: `answer-dialog` (a confirm is pending, `answer_dialog accept:false`, then `click`), `no-dialog`, `after-dialog` (`click` opens a confirm, then `click` gets `after_dialog`, and the page shows `[dialog]`).
- [ ] **Run.** `cd $CORE && swift run logic-checks --write-golden && swift run logic-checks`, then `cd $W && npm test -- src/agent/browser/nativeGolden.test.ts`. Read and stage the six new goldens. Expected: PASS, and no other golden changes.

### Task U2.4: DialogRouter in WebKit

**Files:** new `WebKit/DialogRouter.swift`, `WebKit/WebKitPageDriver.swift`, `WebKit/WebKitRuntime.swift`, `WebKit/AgentBrowserController.swift`, new `$CORE/Tests/AgentBrowserWebKitTests/DialogRouterTests.swift`

- [ ] **Change.**
  - `WebKitPageDriver` conforms to `WKUIDelegate`, and `makeWebView` sets `uiDelegate = self`. The three panel calls go to `DialogRouter`.
  - `DialogRouter` keeps one held dialog per web view on the main thread, with its completion handler and a 120 s GCD timer. At the timer, it applies the fallback.
  - The router implements `DialogPort`. Each method hops to the main thread with `DispatchQueue.main.sync`.
  - `watchDialogs(_:) -> UUID` and `unwatchDialogs(_:)` sit next to `watchCommits` and use a lock. A watcher fires at once when the active tab already has a pending dialog.
  - `decidePolicyFor` ends a pending dialog of its web view with the fallback on a main-frame navigation.
  - `WebKitRuntime` adds `Settled.dialog`. `evaluate` registers the dialog watcher. `run` and `checkVersion` map `.dialog` to `.invalid`.
  - `AgentBrowserController` builds the router with the mode and a presenter closure, and passes it to `StepRunner` as `dialogs`. On a mode change to `user`, the controller shows the pending dialog of the active tab.
  - In user mode, the router shows a `UIAlertController` with the page text and the same buttons. A prompt gets a text field with its default. The user's tap resolves the handler.
- [ ] **Check.** XCTest in `DialogRouterTests`, as listed in spec 4.6. The lifetime test builds the router with a short lifetime through an init argument.
- [ ] **Run.** The `xcodebuild` line with `-only-testing:AgentBrowserWebKitTests/DialogRouterTests`. Then run the line again with `-only-testing:AgentBrowserWebKitTests/RuntimeInjectionTests`. Expected: PASS for both.

### Task U2.5: Hand-back pinning test

**Files:** `src/components/agent/agent-ui-hand-back.test.ts`

- [ ] **Change.** No code change. `choreSeen` already keeps watching on a `failed` read (`agent-ui-hand-back.ts:100-109`).
- [ ] **Check.** A vitest: "a failed chore read while settling goes back to watching and never returns control".
- [ ] **Run.** `cd $W && npm test -- src/components/agent/agent-ui-hand-back.test.ts`. Expected: PASS.

### U2 close

- [ ] **Full check set.** Expected: PASS.
- [ ] **Commit.**
  ```bash
  git -C $W branch --show-current
  git -C $W add -A
  git -C $W commit -m "feat(agent-browser): JS dialogs and answer_dialog" -m "The browser holds alert, confirm and prompt in agent mode, shows them in the observation, and answers them with answer_dialog. User mode shows a native alert. A dialog ends after 120 s with its default answer." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

## Unit U3. Popups and tabs (spec section 5)

### Task U3.1: The tab model

**Files:** new `Logic/Tabs.swift`, new `logic-checks/TabChecks.swift`, `logic-checks/main.swift`

- [ ] **Change.** Add `TabOpen`, `TabClose`, `TabFacts`, `PopupDecision`, `TabPort`, `RebuildOutcome`, `TabRule.maxTabs = 3`, `TabRule.activeAfterClose(closing:active:opener:count:)`, `TabRule.readLines(_:)` and `PopupGate.check(url:scope:mode:)` (spec 5.6).
  - `readLines` writes `<index> host=<host> title=<title>`. A `*` goes before the active line. `host` is `none` when the URL has no host. The title goes through `PageString.sanitize` and `PageString.cap(units: 120)`. Each line is cut at 300 units.
  - `PopupGate` runs the U1 scheme class first, in both modes. In user mode it then opens the popup. In agent mode an `https` host must pass `TaskScope.allows` or `SitePolicy.isPaymentHost`, with no checkout-route refusal. `about:` and `blob:` URLs open. A nil scope blocks `https` in agent mode.
- [ ] **Check.** The pure logic checks of spec 5.7: the close rule cases, the `list_tabs` lines, and "popup: about:blank opens, an out-of-scope https URL is blocked in agent mode and opens in user mode, a payment host with a checkout path opens in agent mode, a upi: URL is a payment app".
- [ ] **Run.** `cd $CORE && swift run logic-checks`. Expected: PASS.

### Task U3.2: Replace rebuildActiveTab with recoverActiveTab

**Files:** `Logic/Ports.swift`, `Logic/StepRunner.swift`, `WebKit/WebKitPageDriver.swift`, `logic-checks/Fakes.swift`, `$CORE/Tests/AgentBrowserWebKitTests/RuntimeInjectionTests.swift`

- [ ] **Change.**
  - `PageDriver.rebuildActiveTab(at:) -> Bool` (`Ports.swift:85`) becomes `recoverActiveTab(at:) -> RebuildOutcome`.
  - `deadTab` (`StepRunner.swift:442-449`) maps `.rebuilt` to `tab_rebuilt`, `.closed` to `tab_closed` and `.refused` to `tab_unresponsive`.
  - The driver keeps the rebuild for now and returns `.rebuilt` or `.refused`.
  - Change `FakeDriver` and `testRebuildActiveTab` (`RuntimeInjectionTests.swift:136`).
  - Search the repo for `rebuildActiveTab` and leave no caller.
- [ ] **Check.** The existing dead-tab logic checks and the golden `StepReply.dead-tab.json` stay the same. Add "tabs: a dead tab that the driver closes is outcome_unknown no_response tab_closed".
- [ ] **Run.** `cd $CORE && swift run logic-checks && git -C $W diff --exit-code modules/agent-browser/golden`. Expected: PASS.

### Task U3.3: The step runner with tabs

**Files:** `Logic/StepRunner.swift`, `logic-checks/Fakes.swift`, `logic-checks/TabChecks.swift`, `logic-checks/StepRunnerChecks.swift`, `logic-checks/GoldenChecks.swift`, new goldens for the pairs `new-tab-url`, `new-tab-target`, `tab-limit`, `close-tab`, `tab-missing`, `list-tabs`

- [ ] **Change.** Spec 5.1, 5.2 and 5.6.
  - `init` gets `tabs: TabPort? = nil`.
  - `new_tab`: `{}` opens `about:blank`. A URL goes through `PolicyGate.checkNavigate`. `.atLimit` gives `not_run/tab_limit`. `.opened(outcome)` maps through `loadResult`.
  - `close_tab`: `.closed` gives `ok`, `.missing` gives `tab_missing`, and `.lastTab` gives `invalid_action`.
  - `list_tabs` gives `ok` with `ActRead(kind: "tabs", lines: TabRule.readLines(…))`.
  - The stop rule gives `after_new_tab` when `currentPage().tabCount` rose during an action other than `new_tab`. This check comes before the navigation check.
  - `echo` copies `targetId` for `new_tab` too. Change `echoesCall` (`StepRunnerChecks.swift:716-720`) the same way.
  - Add `popupDecision(for:)`. It reads `scope` under the lock and calls `PopupGate.check`.
  - Add `FakeTabs`, which opens, closes and lists tabs on `FakeDriver`.
  - Remove `new_tab` from the phase loop at `StepRunnerChecks.swift:698`.
- [ ] **Check.** The runner checks of spec 5.7. In the `new-tab-url` golden, the page shows `tab=1 tabs=2`. The `list-tabs` golden has one `[read] kind=tabs` block.
- [ ] **Run.** `cd $CORE && swift run logic-checks --write-golden && swift run logic-checks`, then `cd $W && npm test -- src/agent/browser/nativeGolden.test.ts`. Read and stage the twelve new goldens. Expected: PASS. A missing `target_id` echo fails I04 here.

### Task U3.4: Popups and tabs in WebKit

**Files:** `WebKit/WebKitPageDriver.swift`, `WebKit/AgentBrowserController.swift`, `modules/agent-browser/ios/AgentBrowserModule.swift`, new `$CORE/Tests/AgentBrowserWebKitTests/TabTests.swift`

- [ ] **Change.** Spec 5.1, 5.5 and 5.6.
  - `init` sets `configuration.preferences.javaScriptCanOpenWindowsAutomatically = true`.
  - `createWebViewWith`: `decidePopup(url)`. For `.paymentApp`, run the U1 hand-off and return nil. For `.block(reason)`, send `onNavBlocked` and return nil. At 3 tabs, send `tab_limit` and return nil. Otherwise build `WKWebView(frame: .zero, configuration: <passed configuration>)`, set both delegates, record the opener and the popup flag, append the tab, make it active, and call `onActiveTabChange`.
  - `webViewDidClose` closes that tab unless it is the last one.
  - `TabPort`: `openTab` uses `makeWebView()` and the existing `navigate` helper. `closeTab` removes the view, ends its pending dialog, cleans every per-web-view map, and applies `TabRule.activeAfterClose`.
  - Document numbers (D10): one sequence under `documentLock`, and one number per tab. `didCommit` gives its tab a new number and calls the watchers only when that tab is active. `switchTab`, a close and a new active tab give the active tab a new number. `documentCounter` returns the number of the active tab.
  - A process termination of a popup tab closes it and sends `onProcessTerminated(false)`. `recoverActiveTab` closes a popup tab and returns `.closed` when another tab is open.
  - The controller passes the driver as `tabs`, sets `decidePopup` to `runner.popupDecision(for:)`, and adds a static `navBlockedListener`. The module adds `onNavBlocked` to `Events` (`AgentBrowserModule.swift:9`) and sends `{reason}`.
- [ ] **Check.** XCTest in `TabTests`, as listed in spec 5.7. Also rerun `RuntimeInjectionTests` and `AgentBrowserWebKitTests`. `testPageFactsComeFromTheActiveTab` and `testSwitchToAMissingTabIsRefused` must still pass.
- [ ] **Run.** The `xcodebuild` line with `-only-testing:AgentBrowserWebKitTests/TabTests`, then the full `xcodebuild` line. Expected: PASS.

### Task U3.5: TypeScript echo, event and lab log

**Files:** `src/agent/client/testing/fake-native.ts`, `src/agent/client/testing/kit.test.ts`, `modules/agent-browser/index.ts`, `src/agent/browser/lab.ts`, `src/agent/browser/lab.test.ts`, `app/(dev)/browser-lab.tsx`

- [ ] **Change.**
  - `echoOf` (`fake-native.ts:128-133`) echoes `target_id` for `navigate` and `new_tab`, as `actionEcho` does (Contract:2241-2246).
  - Add the typed `onNavBlocked` listener with `NavBlockedEvent { reason: 'external_scheme' | 'host_outside_scope' | 'checkout_route' | 'target_unknown' | 'tab_limit' }`.
  - Add `describeNavBlocked` to `lab.ts`, and log the event in the lab.
- [ ] **Check.** Two vitests:
  - "the fake native echoes new_tab target_id". A `new_tab {target_id, url}` step reply passes `validateStepResultForCall`.
  - "describeNavBlocked names the reason".
- [ ] **Run.** `cd $W && npm run typecheck && npm test -- src/agent/client/testing src/agent/browser/lab.test.ts`. Expected: PASS.

### U3 close

- [ ] **Full check set.** Expected: PASS.
- [ ] **Commit.**
  ```bash
  git -C $W branch --show-current
  git -C $W add -A
  git -C $W commit -m "feat(agent-browser): popups as tabs, new_tab, close_tab and list_tabs" -m "A popup opens as a tab with its opener, up to three tabs. The scheme and scope rules refuse a popup and send onNavBlocked. Refs go stale on a tab change, and a background commit does not cut a call on the active tab." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

## Unit U4. execute_js and world (spec section 6)

### Task U4.1: The stage probe in the runtime

**Files:** new `src/agent/runtime/reader/probe.ts`, `src/agent/runtime/bridge.ts`, `src/agent/runtime/index.ts`, `src/agent/runtime/bridge.test.ts`, new `tests/runtime/probe.spec.ts`, new `modules/agent-browser/golden/runtime/probe.cart.json`, `Logic/RuntimeBridgeTypes.swift`, `logic-checks/RuntimeBridgeChecks.swift`, generated `WebKit/RuntimeSource.generated.swift`

- [ ] **Change.**
  - `bridge.ts` adds `ProbeCall = { payment_hosts }` and `ProbeReply = { stage: Stage, secret_focused: boolean }` next to `ChoreCall` (`bridge.ts:164-165`).
  - `probe(call)` calls `rememberPaymentHosts`, then `readStage()`. It walks down open shadow roots from `document.activeElement` and calls `isSecretField` on the focused element.
  - `__ky` gets `probe` (`index.ts:9-19`, `:27`). Import `bridge.ts` with `import type` only.
  - Swift adds `ProbeCall` with `bridgeObject()` and the `Codable` `ProbeReply`.
  - `bridge.test.ts` lists `probe.cart.json` and maps `probe` to `ProbeReply` (`bridge.test.ts:8-13`, `:27-37`).
- [ ] **Check.**
  - The Playwright cases of spec 6.6 in `probe.spec.ts`.
  - The golden parses in vitest.
  - `RuntimeBridgeChecks` decodes the golden in Swift.
- [ ] **Run.** `cd $W && npm run build:runtime && npm run test:runtime && npm test -- src/agent/runtime && node scripts/build-agent-runtime.mjs --check`, then `cd $CORE && swift run logic-checks`. Expected: PASS. The bundle stays under 250,000 bytes.

### Task U4.2: The script model

**Files:** new `Logic/Scripts.swift`, new `logic-checks/ScriptChecks.swift`, `logic-checks/main.swift`

- [ ] **Change.** Spec 6.1 and 6.5.
  - Add `ScriptWorld` and `ScriptRun`.
  - Add `ScriptGate.check(stage:world:secretFocused:)`. A dictionary from stage to the allowed worlds holds the stage table. A missing stage uses the `unknown` row.
  - Add `ScriptRead.make(_:)`, which sanitizes, masks the digit runs with `{{secret}}`, splits into lines of at most 300 units without a cut inside the marker, and keeps a head and a tail of up to 3,000 units each.
  - Add `ScriptSource.body(script:)`. It holds the normalizer and the wrapper. The wrapper returns the tag `R` and the normalized JSON, or the tag `T` after a throw or a rejection.
- [ ] **Check.** The pure checks of spec 6.6:
  - The stage table.
  - The secret field.
  - The script read cases.
  - "script: the wrapper body holds the script inside an async function and a try".
- [ ] **Run.** `cd $CORE && swift run logic-checks`. Expected: PASS.

### Task U4.3: The step runner with execute_js

**Files:** `Logic/ContractTypes.swift`, `Logic/Ports.swift`, `Logic/StepRunner.swift`, `logic-checks/Fakes.swift`, `logic-checks/ScriptChecks.swift`, `logic-checks/StepRunnerChecks.swift`, `logic-checks/GoldenChecks.swift`, new goldens for the pairs `script-ok`, `script-error`, `script-stage`, `script-field`

- [ ] **Change.** Spec 6.1, 6.2 and 6.5.
  - `ActionPayload` gets `script: String?` and `world: String?` (`ContractTypes.swift:15-42`).
  - `PageDriver` gets `beginCheckoutGuard()` and `endCheckoutGuard() -> Bool`. `FakeDriver` records them.
  - `init` gets `scripts: ScriptPort? = nil`.
  - The `execute_js` case:
    1. No port gives `phase_unavailable`.
    2. Read `world` from the action. Absent means `isolated`.
    3. Call `probe` with the payment hosts and `min(readCallMs, left)`. A probe that does not give a value gives `stage_not_allowed/probe_failed`.
    4. Run `ScriptGate`.
    5. Call `run` with the time left, capped at 45,000 ms.
    6. Map the result as in spec 6.1.
  - `perform` calls `beginCheckoutGuard()` before the probe and `endCheckoutGuard()` after settle. A true result makes the action `commit_blocked/cart_cta`, detail `checkout_route`. The read then drops.
  - `FakeScripts` returns set probe and run replies.
  - Remove `execute_js` from the phase loop at `StepRunnerChecks.swift:698`. The loop now lists `screenshot`, `get_cookies`, `set_cookies`, `set_user_agent`, `set_viewport` and `fetch`.
- [ ] **Check.**
  - The runner checks of spec 6.6.
  - "phase: the six gated actions are not_run not_sent phase_unavailable".
  - The four goldens. The `script-ok` read shows `｛` for `{`.
- [ ] **Run.** `cd $CORE && swift run logic-checks --write-golden && swift run logic-checks`, then `cd $W && npm test`. Read and stage the eight new goldens. Expected: PASS. `MirrorFixtureChecks` still decodes every fixture.

### Task U4.4: Scripts in WebKit

**Files:** `WebKit/WebKitRuntime.swift`, `WebKit/WebKitPageDriver.swift`, `WebKit/AgentBrowserController.swift`, new `$CORE/Tests/AgentBrowserWebKitTests/ScriptTests.swift`

- [ ] **Change.**
  - `WebKitRuntime` conforms to `ScriptPort`. `probe` uses `run("probe", …)` with the version check.
  - `run(_:world:deadlineMs:)` uses `evaluate` with `WKContentWorld.world(name: "kyaloon-scratch")` for `isolated` and `.page` for `page`, and the body from `ScriptSource.body`. It never uses `kyaloon-agent`.
  - The tag `R` gives `.returned(json)`. The tag `T` gives `.threw`.
  - A WebKit error whose `WKJavaScriptExceptionMessage` starts with `SyntaxError`, with no reply, gives `.syntaxError`. Any other error gives `.threw`.
  - `.navigated` gives `.navigated`, and a timeout gives `.timedOut`. A pending dialog ends the wait as in U2.
  - The driver keeps the checkout guard flag on the main thread. While the flag is on, `decidePolicyFor` cancels a main-frame navigation of the active tab whose URL matches `SitePolicy.isCheckoutRoute`, and records it.
  - The controller passes the runtime as `scripts`.
- [ ] **Check.**
  - XCTest in `ScriptTests`, as listed in spec 6.6.
  - Add `testAScriptThatSetsLocationToCheckoutIsBlocked`.
- [ ] **Run.** The `xcodebuild` line with `-only-testing:AgentBrowserWebKitTests/ScriptTests`. Expected: PASS.

### U4 close

- [ ] **Full check set.** Expected: PASS, including `node scripts/build-agent-runtime.mjs --check` and `npm run test:runtime`.
- [ ] **Commit.**
  ```bash
  git -C $W branch --show-current
  git -C $W add -A
  git -C $W commit -m "feat(agent-browser): execute_js in the scratch and page worlds" -m "A script runs in kyaloon-scratch by default, or in the page world. A stage probe refuses scripts on login and payment, and page scripts on checkout stages. Swift masks long digit runs and cuts the result to the contract caps." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

## Lab run on kyaloon-verify

Do this after U4. It shows the four items in the real app, not only in tests.

- [ ] **Step 1: Build.** Run: `cd $W && npx expo run:ios --device "kyaloon-verify"`. Then run `npx expo start --dev-client` in a second terminal. Sign out, then open the browser lab.
- [ ] **Step 2: U1.** Load a local page with a `upi://pay` link. In agent mode, the lab logs `blocked`. Switch to user mode, then tap the link. The lab logs `opening`, then `no_app`. The simulator has no UPI app.
- [ ] **Step 3: U2.** Run a `click` on a button that calls `confirm()`. The reply shows `[dialog] kind=confirm` and `after_dialog`. Run `answer_dialog accept:true`. The page shows the confirmed state.
- [ ] **Step 4: U3.** Run a `click` on a `target=_blank` link that is in scope. The page shows `tab=1 tabs=2`. Run `list_tabs` and then `close_tab {index: 1}`.
- [ ] **Step 5: U4.** Run `execute_js {script: "return document.title"}`. The reply has one `[read] kind=script` block.
- [ ] **Step 6: Record.** Write each result into the PR body. The owner opens the PR. This plan does not push.

## Unresolved questions

These come from spec section 8 and section 9. They do not block a task.

1. O1: Confirm that the node 21 ledger is "the journal".
2. O2: Confirm option B over R4:39.
3. O3: Keep `unknown` in the cart row, or move it?
4. O4: Accept no order gate on dialogs for the alpha.
5. RN1: resolved 2026-10-23. Payment hosts pass the popup gate in agent mode, and user mode uses the scheme rule only.
6. RN2: Keep the checkout guard of Task U4.3 and Task U4.4, or drop it?
