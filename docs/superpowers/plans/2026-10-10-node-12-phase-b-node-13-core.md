# Node 12 Phase B and Node 13 Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the page runtime into the agent browser, so the model can read a page and click, type, scroll and read on it, with settle, refs and observation format 2.

**Architecture:** A TypeScript runtime (`src/agent/runtime/`, vendored Playwright reader) is bundled by esbuild into one string and embedded in a generated Swift file. Swift injects it into the `kyaloon-agent` content world, calls it through a typed bridge (version 1), settles after actions, and composes observation format 2 with the budget. The step runner of phase A stays the one place that orders a step.

**Tech Stack:** TypeScript (strict), esbuild, `@playwright/test` (WebKit), vitest, Swift 6 toolchain in Swift 5 mode, WebKit, Expo modules.

**Spec:** `docs/superpowers/specs/2026-10-10-node-12-phase-b-node-13-core-design.md` (this branch). Also: node 12 spec `2026-10-05-node-12-agent-browser-design.md`, contract release 4 spec in kyaloonAI PR #39.

## Global Constraints

- Contract release 4 must be adopted in this repo first (release 4 plan, Task 9): `src/agent/contracts/observation-v2.ebnf` exists and `AGENT_CONTRACTS_RELEASE` names the release 4 commit.
- The runtime never writes into the page DOM: no attribute, node, style or class.
- The runtime runs only in `WKContentWorld.world(name: "kyaloon-agent")`, main frame only.
- The runtime bundle contains no zod and is at most 250 KB. The build script fails otherwise.
- Settings (Swift `RuntimeSettings`): poll 100 ms, quiet 300 ms, settle cap 2,000 ms, settle cap after a navigation commit 5,000 ms, bot-check wait 60,000 ms past the step deadline, dead tab 120,000 ms (existing `RecoverySettings`), highlight 600 ms, observe and read call deadline 10,000 ms capped by the step.
- Budgets: observation target 8,000 units and maximum 16,000; the encoded `StepReply` at most 61,440 bytes; one read at most 6,000 units, all reads at most 8,000, one line at most 300; label 120 units; static text 300 units.
- `ref = ref_base + n`, `ref_base = documentCounter × 100_000`.
- No order gate (owner, 2026-10-10). `input_text` into a secret field or a `search` field returns `not_run` / `field_not_allowed`.
- Swift timers are GCD timers on `DispatchTime`. Never `Task.sleep`. WebKit calls run on the main thread. The runner's queue never blocks the main thread.
- TypeScript strict: no `any`, no `@ts-ignore`, no `@ts-nocheck`, also in vendored files.
- After `npm install`, `grep -c '"node_modules/@rolldown/binding-' package-lock.json` prints 15 (repo CLAUDE.md).
- After any change under `src/agent/runtime/`, run `npm run build:runtime` and commit the regenerated `RuntimeSource.generated.swift` in the same commit. CI runs `--check`.
- The runtime gets each action as the JSON object the Worker sent (`StepRequest.rawActions`), never an `ActionPayload` encoded again. `ActionPayload` drops release 4 fields.
- Contract names (reasons, statuses, stages, field classes, layer kinds, frame classes, `Signals` keys) come from `src/agent/contracts/agent-contracts.ts`. Do not invent a name. A missing one is a contract change.
- Open PR #15 bans code comments. If it has merged when work starts: new code has no comments, and Task 2 adds `src/agent/runtime/vendor/**` and `RuntimeSource.generated.swift` to the linter exceptions. Apache-2.0 section 4 requires the license and change notices in the vendored files.
- PR to `main`.

## Review Focus

1. A click that starts a full page load can cut the runtime call before it replies. When the document counter rises during `act`, the action is `ok` and the rest of the batch is `not_run` / `after_navigation`, not `outcome_unknown`. Test in Task 10.
2. Two `observe` calls with no page change give the same refs and no `*` marker. Test in Task 4.
3. A secret field that the browser or the page fills itself (a saved password, a prefilled one-time code) shows `{{secret}}` in every output, including reads. Tests in Tasks 5 and 6.
4. A string cut at 120 or 300 units in the middle of an emoji must not leave a lone surrogate (contract I07 `invalid_unicode`). Test in Task 4.
5. A bot check that appears during settle: the step replies once, after at most 60 s past its deadline, with detail `challenge_wait`, and never twice. Test in Task 10.

## File map

| Path | Responsibility |
|---|---|
| `src/agent/runtime/index.ts` | `globalThis.__ky` entry: version, observe, act, settle, locate, signals |
| `src/agent/runtime/bridge.ts` | zod schemas and types of the bridge, `BRIDGE_VERSION = 1` |
| `src/agent/runtime/text.ts` | Page-string substitution and Unicode-safe cutting |
| `src/agent/runtime/refs.ts` | `RefRegistry`: base, element↔ref, fresh |
| `src/agent/runtime/reader/{aria,items,layout,fields,stage,signals,siteHints}.ts` | The reader |
| `src/agent/runtime/act/{targets,pointer,typing,keys,scroll,wait,reads,index}.ts` | The actions |
| `src/agent/runtime/settle.ts` | Settle |
| `src/agent/runtime/vendor/playwright/**` | 9 vendored files, `LICENSE`, `NOTICE`, `README.md` |
| `scripts/build-agent-runtime.mjs` | esbuild bundle, generated Swift file, `--check` |
| `playwright.config.ts`, `tests/runtime/*.spec.ts`, `tests/runtime/pages/*.html` | WebKit runtime tests and fixture pages |
| `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/{RuntimeBridgeTypes,RuntimeSettings,ObservationComposer,AppActivity,ActionRegistry}.swift` | Typed bridge, settings, composer, scene state, registry copy |
| `.../AgentBrowserLogic/{Ports,StepRunner,PolicyGate,ContractTypes,BrowserBridge}.swift` | Changed |
| `.../AgentBrowserWebKit/{WebKitRuntime,SceneObserver,HighlightOverlay,RuntimeSource.generated}.swift` | New |
| `.../AgentBrowserWebKit/{WebKitPageDriver,AgentBrowserController}.swift` | Changed |
| `modules/agent-browser/golden/runtime/*.json` | Bridge goldens (hand-written runtime replies) |
| `modules/agent-browser/golden/registry/action-registry.json` | The Swift registry, written by `logic-checks` |
| `.github/workflows/agent-runtime.yml` | Runtime CI job |

---

### Task 0: Preconditions and baseline

- [ ] **Step 1: Check release 4.** Run: `test -f src/agent/contracts/observation-v2.ebnf && grep AGENT_CONTRACTS_RELEASE .github/workflows/agent-contracts.yml`. Expected: the file exists and the SHA is the release 4 commit. Otherwise stop: the release 4 plan comes first.
- [ ] **Step 2: Branch** `rohan/node-12-phase-b` from `origin/main`.
- [ ] **Step 3: Baseline.** Run: `npm run typecheck && npm test && (cd modules/agent-browser/ios/Core && swift run logic-checks)`. Expected: PASS.

### Task 1: The two phase A fixes

**Files:**
- Modify: `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/StepRunner.swift`
- Test: `modules/agent-browser/ios/Core/Sources/logic-checks/StepRunnerChecks.swift`

**Interfaces:**
- Produces: `private func beginAction() -> Bool` (one locked section: returns false when a cancel is pending, else counts the action as started). `loadUrl` calls `begin`-style locking and throws `BrowserError.busy` while a step runs.

- [ ] **Step 1: Write the failing checks.**
  - `"cancel after start says stopping_after_current"`: a fake runtime whose `act` calls `runner.cancel` for the running call. Expect the cancel reply `stopping_after_current`, action 0 `ok`, action 1 `aborted` / `user_stop`.
  - `"cancel before start says cancelled_before_start and runs nothing"`: a test hook that cancels before action 0 begins. Expect the reply `cancelled_before_start` and the fake runtime called 0 times.
  - `"loadUrl during a step is busy"`: a fake driver whose `load` blocks until released. Start a step on another queue, then call `loadUrl`. Expect `BrowserError.busy`.
- [ ] **Step 2: Run them and watch them fail.** Run: `cd modules/agent-browser/ios/Core && swift run logic-checks`. Expected: FAIL on the busy check.
- [ ] **Step 3: Implement** `beginAction()` in place of `takeCancel()` plus `markStarted()`, and the lock in `loadUrl`.
- [ ] **Step 4: Run the checks.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -am "fix(agent-browser): atomic cancel check and a locked loadUrl"`

### Task 2: Vendored reader and the build pipeline

**Files:**
- Create: `src/agent/runtime/vendor/playwright/` with `injected/{ariaSnapshot,roleUtils,domUtils,ariaSnapshotDistiller}.ts`, `isomorphic/{ariaSnapshot,ariaSnapshotRenderer,stringUtils,cssTokenizer,yaml}.ts`, `LICENSE`, `NOTICE`, `README.md`
- Create: `src/agent/runtime/index.ts`, `scripts/build-agent-runtime.mjs`, `playwright.config.ts`, `tests/runtime/version.spec.ts`
- Generated: `modules/agent-browser/ios/Core/Sources/AgentBrowserWebKit/RuntimeSource.generated.swift`
- Modify: `package.json` (devDependencies `esbuild`, `@playwright/test`; scripts `build:runtime`, `test:runtime`), `.gitignore` (`src/agent/runtime/.build/`)

**Interfaces:**
- Produces: `npm run build:runtime` (`node scripts/build-agent-runtime.mjs`) writes `src/agent/runtime/.build/runtime.js` and the Swift file `public enum RuntimeSource { public static let script: String }`. `npm run test:runtime` is `npm run build:runtime && playwright test`. `node scripts/build-agent-runtime.mjs --check` exits 1 when the committed Swift file differs. `__ky.version === 1`. Vitest keeps its `src/**/*.test.ts` include, so it never loads `tests/runtime/*.spec.ts`.

- [ ] **Step 1: Vendor.** Copy the 9 files from the Playwright tag `v1.64.0`. The 9th file is `isomorphic/yaml.ts`, because `isomorphic/ariaSnapshotRenderer.ts` imports `yamlEscapeKeyIfNeeded` and `yamlEscapeValueIfNeeded` from it. Replace `@isomorphic/...` imports with relative paths. Replace the `import type * as yamlTypes from 'yaml'` use with a local type that covers the fields used. Add `/*! Copyright (c) Microsoft Corporation. Licensed under the Apache License, Version 2.0. Modified by Kyaloon. */` at the top of each file. Write `README.md` with the tag, the commit SHA and every change. Run: `npm run typecheck`. Expected: PASS. Fix strict errors with the smallest change and list each change in the README.
- [ ] **Step 2: Write the failing test.** `tests/runtime/version.spec.ts`: load `about:blank`, add `src/agent/runtime/.build/runtime.js` with `page.addInitScript`, expect `await page.evaluate(() => globalThis.__ky.version)` to be `1`.
- [ ] **Step 3: Implement the build.** esbuild: entry `src/agent/runtime/index.ts`, `bundle`, `format: 'iife'`, `target: 'safari17'`, `minify`, `legalComments: 'external'`. Fail when the output contains `zod` or exceeds 250,000 bytes. The Swift file uses a raw string literal whose `#` count does not occur in the source. Add the devDependencies with `npm install -D esbuild @playwright/test`, then check the rolldown count.
- [ ] **Step 4: Run.** Run: `npx playwright install webkit && npm run test:runtime && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat(agent-runtime): vendored Playwright reader and the runtime build"`

### Task 3: The typed bridge

**Files:**
- Create: `src/agent/runtime/bridge.ts`, `src/agent/runtime/bridge.test.ts`, `modules/agent-browser/golden/runtime/{observe.product,act.click-ok,act.covered,act.read-text,settle.ok,settle.challenge,locate.ok}.json`
- Create: `modules/agent-browser/ios/Core/Sources/AgentBrowserLogic/RuntimeBridgeTypes.swift`, `.../logic-checks/RuntimeBridgeChecks.swift`
- Modify: `.../AgentBrowserLogic/ContractTypes.swift` (`Signals` fields, `ActionPayload.settle`, `StepRequest.rawActions`, `ContractCoding.decodeStep`), `.../AgentBrowserLogic/BrowserBridge.swift` (`step` uses `decodeStep`)

**Interfaces:**
- Produces (TypeScript, `bridge.ts`):
  ```ts
  BRIDGE_VERSION = 1
  ObserveCall { ref_base: number; payment_hosts: string[] }
  ObserveParts { stage: Stage; view?: {screen, screens, width, height, scrolled}; blocking: {kind: LayerKind, label, covers, items: ObservationItem[]}[];
                 content: { items: ObservationItem[]; truncated: number } | { unavailable: 'loading' };
                 offscreen?: {above, below, landmarks_below?: string[]}; frames?: {origin, class: FrameClass, covers}[]; signals: Signals }
  ActBefore { href: string; cart_count?: number; stage: Stage }
  ActRead { kind: ReadKind; lines: string[]; truncated: number }
  ActCall { index: 0|1|2|3; action: Action; ref_base: number }
  ActOutcome { status: ActionStatus; reason?: ActionReason; detail?: string; ref_hint?: number; read?: ActRead; before?: ActBefore }
  SettleCall { action: Action; before?: ActBefore; poll_ms: number; quiet_ms: number; cap_ms: number }
  SettleOutcome { result: 'ok' | 'expect_failed' | 'challenge'; ms: number; stage: Stage }
  LocateCall { action: Action; ref_base: number }
  LocateOutcome { rect: { x: number; y: number; width: number; height: number } } | { reason: 'ref_unknown' | 'selector_none' | 'point_outside' | 'hidden' }
  ```
  `Stage`, `Signals`, `Action`, `ActionStatus`, `ActionReason`, `ReadKind`, `LayerKind`, `FrameClass` and `ObservationItem` come from `src/agent/agent-contracts.ts`. `ActOutcome` follows the contract's status-to-reason table. Runtime modules import `bridge.ts` with `import type` only.
- Produces (Swift replies): `Codable` structs with camelCase names, decoded with `ContractCoding`: `ObserveParts`, `ObservationItemPart` (an enum on `kind`), `ActOutcome`, `ActRead`, `ActBefore`, `SettleOutcome` (`result: SettleResult`), `LocateOutcome` (`.rect(x:y:width:height:)` or `.reason(String)`).
- Produces (Swift calls): plain structs that `ContractCoding` never encodes: `ObserveCall(refBase:paymentHosts:)`, `ActCall(index:action:rawAction:refBase:)`, `SettleCall(action:rawAction:before:pollMs:quietMs:capMs:)`, `LocateCall(rawAction:refBase:)`. `action` is the decoded `ActionPayload`. `rawAction` is the action's JSON text as sent.
- Produces (Swift, `ContractTypes.swift`): `Signals` gets `cartCount: Int?`, `priceInr: Double?`, and `outOfStock`, `challenge`, `loginWall`, `otpPrompt`, `locationPrompt`, `appWall` as `Bool?`. `ActionPayload` gets `settle: String?`. `StepRequest` gets `rawActions: [String]`, outside its `CodingKeys`. `ContractCoding.decodeStep(_ json: String) throws -> StepRequest` fills `rawActions` with `JSONSerialization`, so no key changes its case.

- [ ] **Step 1: Write the failing tests.**
  - `bridge.test.ts`: each golden in `golden/runtime/` parses with its schema. `act.covered.json` has `status: 'not_run'`, `reason: 'covered'` and a `ref_hint`. A copy with `status: 'not_run'` and `reason: 'expect_failed'` fails (that reason belongs to `no_effect`).
  - `RuntimeBridgeChecks`: each golden decodes in Swift. `decodeStep` on `{"task_id":"t","tool_use_id":"u","deadline_ms":5000,"actions":[{"type":"click","selector":".add","match":"ADD","settle":"skip"}]}` gives a `rawActions[0]` that parses to an object with `selector` `.add` and `match` `ADD`, and `actions[0].settle == "skip"`. `Signals` decodes `{"cart_count":2,"app_wall":true}` and encodes back to the same JSON.
- [ ] **Step 2: Run them and watch them fail.** Run: `npm test -- src/agent/runtime/bridge.test.ts`. Expected: FAIL (no module).
- [ ] **Step 3: Implement** the schemas, the Swift types and `decodeStep`. `BrowserBridge.step` calls `decodeStep`.
- [ ] **Step 4: Run.** Run: `npm test && (cd modules/agent-browser/ios/Core && swift run logic-checks)`. Expected: PASS, and no file in `golden/*.json` changes (nil signals are not encoded).
- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat(agent-runtime): typed bridge version 1 with goldens"`

### Task 4: Refs, text and the reader core

**Files:**
- Create: `src/agent/runtime/{text,refs}.ts`, `src/agent/runtime/text.test.ts`, `src/agent/runtime/reader/{aria,items,layout}.ts`, `tests/runtime/pages/{product,app-wall,layers}.html`, `tests/runtime/observe.spec.ts`
- Modify: `src/agent/runtime/vendor/playwright/injected/ariaSnapshot.ts` (ref assignment calls the registry; listed in the README)

**Interfaces:**
- Produces: `sanitizePageText(raw: string): string`, `cutUnits(value: string, max: number): string` (ends with `…`, never splits a surrogate pair), `class RefRegistry { setBase(base: number): void /* the first call in a document wins */; refFor(el: Element): number; element(ref: number): Element | undefined; beginObserve(): void; isFresh(ref: number): boolean }`, `observe(call: ObserveCall): ObserveParts`.

- [ ] **Step 1: Write the failing tests.**
  - `text.test.ts`: for `['a<b', '{x}', 'plain', '‹already›']`, `sanitizePageText` equals the contract's `sanitizePageText`. `cutUnits('😀'.repeat(70), 120)` has no lone surrogate and length at most 120.
  - `observe.spec.ts` on `app-wall.html` (a product page with a `role="dialog"` "Get the blinkit app" layer and a "Continue on web" `div` with a click listener): `blocking[0].kind === 'app_wall'`; one item in the layer is named `Continue on web` with a ref; no content item lies under the layer.
  - On `product.html` with `ref_base: 300000`: every ref is above 300000; two calls give the same refs; no item is `fresh` on either call; after the page adds a button, the third call marks only that button `fresh`. A fourth call with `ref_base: 400000` keeps every ref under 400000 (the first base wins).
  - A `MutationObserver` in the page counts 0 mutations during 3 `observe` calls on `product.html`.
  - `layers.html`: a fixed layer at the bottom over 40 % of the viewport is `bottom_sheet`; a `role="dialog"` strip at the top over 10 % is `banner`; a centered `aria-modal="true"` box is `modal`. With 9 dialogs, `blocking` has 8 layers. A layer with 40 buttons has 30 items.
  - A button under a fixed header (header under 30 %, so not a layer) is not in `content`. A `role="feed"` element with a ref becomes `generic`.
  - `product.html` at the top: `offscreen.above` is 0, `offscreen.below` is above 0, `landmarks_below` has at most 5 headings in document order. After a scroll of one viewport, `view.screen` rises by 1.
  - A title of 200 characters is cut to at most 120 units and ends with `…`. A `<` in a label becomes `‹`.
- [ ] **Step 2: Run them and watch them fail.** Run: `npm test -- src/agent/runtime/text.test.ts && npm run build:runtime && npm run test:runtime`. Expected: FAIL.
- [ ] **Step 3: Implement** spec 5.1 and 5.2 steps 1 to 9.
- [ ] **Step 4: Run.** Same commands. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat(agent-runtime): refs and the page reader"`

### Task 5: Fields, secrets, stage and signals

**Files:**
- Create: `src/agent/runtime/reader/{fields,stage,signals,siteHints,frames}.ts`, `src/agent/runtime/reader/{fields,stage}.test.ts`, `tests/runtime/pages/{login-otp,cart-drawer,challenge,out-of-stock,payment-frame}.html`, `tests/runtime/reader.spec.ts`

**Interfaces:**
- Produces: `classifyField(facts: FieldFacts): FieldClass` with `FieldFacts { tag; type; autocomplete; inputmode; maxlength; name; id; label; placeholder; groupSize }`; `classifyStage(facts: StageFacts): Stage` with `StageFacts { url: URL; challenge: boolean; paymentHost: boolean; fieldClasses: FieldClass[]; orderPlacedText: boolean; phoneLoginForm: boolean; cartHeadingWithLines: boolean; productHeadings: number; pricedAddControls: number; hint?: Stage }` (`hint` comes from `siteHints.ts`); `readStageFacts(paymentHosts: string[]): StageFacts`; `readSignals(): Signals`; `classifyFrame(origin: string, paymentHosts: string[]): FrameClass`.

- [ ] **Step 1: Write the failing tests.**
  - `fields.test.ts`: `{type:'password'}` → `password`; `{autocomplete:'one-time-code'}` → `otp`; `{maxlength:1, inputmode:'numeric', groupSize:6}` → `otp`; `{label:'UPI PIN'}` → `upi_pin`; `{label:'PIN code', maxlength:6}` → `pincode`; `{autocomplete:'cc-number'}` → `card`; `{autocomplete:'cc-csc'}` → `cvv`; `{type:'search'}` → `search`; `{autocomplete:'tel'}` → `phone`; `{label:'Flat, house no.'}` → `address_line1`; nothing known → `other`.
  - `stage.test.ts`, each case over an empty `StageFacts` at `https://blinkit.com/`: `{challenge, fieldClasses:['card']}` → `challenge` (first match wins); `{fieldClasses:['cvv']}` → `payment`; `{paymentHost}` → `payment`; `{orderPlacedText, url:'…/order/1/success'}` → `confirmation`; `{fieldClasses:['otp']}` → `login`; `{fieldClasses:['address_line1','pincode']}` → `address`; `{hint:'slot'}` → `slot`; `{url:'…/cart'}` → `cart`; `{productHeadings:1, pricedAddControls:1}` → `product`; `{pricedAddControls:3}` → `listing`; `{hint:'search'}` → `search`; `{hint:'account'}` → `account`; `{}` → `unknown`.
  - `reader.spec.ts`: `login-otp.html` → stage `login`, `otp_prompt` true, each OTP box value `{{secret}}` after the page fills `1234`, and a password field prefilled by script shows no value. `cart-drawer.html` → stage `cart`, `cart_count` 2. `product.html` → stage `product`, `price_inr` 194 (the MRP ₹349 with `line-through` is ignored). `challenge.html` (a "Just a moment..." title and an iframe from `https://challenges.cloudflare.com`, routed by the test to a local body) → stage `challenge`, `challenge` true, `frames[0].class` `challenge`. `payment-frame.html` with an iframe from `https://api.razorpay.com` and `payment_hosts: ['razorpay.com']` → `frames[0].class` `payment`, stage `payment`. `out-of-stock.html` → `out_of_stock` true.
- [ ] **Step 2: Run them and watch them fail.** Run: `npm test -- src/agent/runtime/reader && npm run test:runtime`. Expected: FAIL.
- [ ] **Step 3: Implement** spec 5.3 and 5.4. The Blinkit and Zepto URL hints go in `siteHints.ts`.
- [ ] **Step 4: Run.** Same commands. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat(agent-runtime): fields, secret masking, stage and signals"`

### Task 6: Targets and the actions

**Files:**
- Create: `src/agent/runtime/act/{targets,pointer,typing,keys,scroll,wait,reads,index}.ts`, `tests/runtime/pages/{actions,react-input,covered,offscreen-drawer}.html`, `tests/runtime/pages/vendor/react18/{react,react-dom}.production.min.js` (React 18.3.1 UMD, MIT headers kept), `tests/runtime/act.spec.ts`

**Interfaces:**
- Produces: `act(call: ActCall): Promise<ActOutcome>`, `locate(call: LocateCall): LocateOutcome`, `resolveTarget(action: Action, registry: RefRegistry): { element: Element } | { reason: 'ref_unknown' | 'selector_none' | 'point_outside' }`, `PHASE_B_ACTIONS: ReadonlySet<ActionType>` (all page and read actions of spec 5.6). Other types return `not_run` / `not_sent` / detail `phase_unavailable`. Every `act` reply for an action that started carries `before`.

- [ ] **Step 1: Write the failing tests** in `act.spec.ts`:
  - `click` on a `div` ADD with a listener: the page counter rises by 1, detail `method:pointer`, `before.href` is the page URL and `before.stage` is `product`. The event order the page logs is `pointerover, pointerenter, mouseover, mouseenter, pointerdown, mousedown, pointerup, mouseup, click`.
  - `click` with `selector: '.add', match: 'ADD'` hits the second `.add` (the first has other text). `x`/`y` at the button center hits it. `x: 5000` gives `point_outside`. `ref: 12` (no document base) gives `not_run` / `ref_unknown`.
  - `covered.html`: `click` on the covered button gives `not_run` / `covered` with `ref_hint` of the cover. A `disabled` button gives `not_run` / `disabled`.
  - `offscreen-drawer.html` (a drawer at `left: 390px`): `click` on its minus button works and the detail is `offscreen_target`.
  - `react-input.html` (React 18 controlled input that mirrors its state into a span): `input_text` `560034` makes the span show `560034`. An input whose page code resets each value gives `no_effect` / `no_change` / detail `value_reverted`.
  - `input_text` into `type="password"` and into `type="search"` gives `not_run` / `field_not_allowed`.
  - `select_option` with `option_text: '2 lb'` sets the native select and fires `change`. A missing option gives `option_missing`.
  - `press_key` Enter in a form input calls the form's submit handler once. Tab moves focus to the next field.
  - `hover` fires `mouseover` on the target.
  - `scroll {direction: 'down', screens: 1}` moves `scrollY` by 90 % of the viewport height (±1 px). `scroll_to_text 'Reviews'` brings the heading into the viewport. A missing text gives `text_not_found`.
  - `wait_for {dom_stable: true, timeout_ms: 2000}` returns `ok` after the page stops a 1 s mutation burst. `wait_for {text_visible: 'Never', timeout_ms: 300}` gives `timeout` / `wait_expired`.
  - Reads: `get_text` returns lines of at most 300 units and at most 6,000 units in total. `find_elements` with `selector: 'button'` lists roles, names and refs. `get_page_info` returns 5 lines. `scroll_and_collect` stops at the page end.
  - Masking in reads, on `login-otp.html` after the page fills the OTP boxes with `1234`: no line of `find_elements {selector: 'input'}`, `get_readable` or `extract {query: 'code'}` contains `1234`.
  - `execute_js`, `get_cookies` and `new_tab` give `not_run` / `not_sent` / `phase_unavailable`.
- [ ] **Step 2: Run them and watch them fail.** Run: `npm run test:runtime`. Expected: FAIL.
- [ ] **Step 3: Implement** spec 5.5 and 5.6.
- [ ] **Step 4: Run.** Same commands, then `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat(agent-runtime): targets, page actions and reads"`

### Task 7: Settle

**Files:**
- Create: `src/agent/runtime/settle.ts`, `tests/runtime/pages/settle.html`, `tests/runtime/settle.spec.ts`

**Interfaces:**
- Consumes: `readSignals`, `readStageFacts`, `classifyStage` (Task 5). `__ky.signals` is `readSignals`.
- Produces: `settle(call: SettleCall): Promise<SettleOutcome>`. It reads `expect` from `call.action` and keeps no state between calls.

- [ ] **Step 1: Write the failing tests.** With `poll_ms: 100, quiet_ms: 300, cap_ms: 2000`, and `before` taken from the page before the change:
  - `expect: {kind: 'cart_count_delta', delta: 1}` and a page that raises the cart count after 500 ms → `ok` with `ms` under 1,000.
  - The same expectation with no change → `expect_failed` with `ms` at least 2,000. The same expectation with no `before` → `expect_failed`.
  - `url_changes` after a `pushState` → `ok`. `url_changes` with no `before` → `ok`. `url_contains 'cart'` after a `pushState` to `/cart` → `ok`.
  - `value_equals` (the ref of an input, `'2'`) after the page sets the value 2 → `ok`. `gone` (the ref of a toast) after the page removes it → `ok`. `appears 'Added'` after the page adds that text → `ok`.
  - No `expect` and a 600 ms mutation burst → `ok` with `ms` between 900 and 1,500.
  - A page that becomes a challenge page during settle → `challenge`.
  - `stage` is the stage at the end: `cart` after the page opens its cart drawer, while `before.stage` was `product`.
- [ ] **Step 2: Run them and watch them fail.** Run: `npm run test:runtime`. Expected: FAIL.
- [ ] **Step 3: Implement** spec 5.7 steps 2, 3 and 5, and the challenge result.
- [ ] **Step 4: Run.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat(agent-runtime): settle"`

### Task 8: The Swift runtime port and injection

**Files:**
- Modify: `.../AgentBrowserLogic/Ports.swift` (protocol), `.../AgentBrowserWebKit/WebKitPageDriver.swift`
- Create: `.../AgentBrowserWebKit/WebKitRuntime.swift`, `.../AgentBrowserLogic/RuntimeSettings.swift`
- Test: `modules/agent-browser/ios/Core/Tests/AgentBrowserWebKitTests/RuntimeInjectionTests.swift`

**Interfaces:**
- Produces:
  ```swift
  public enum RuntimeReply<T> { case value(T), timedOut, invalid, notSent(detail: String) }
  public protocol PageRuntime: AnyObject {   // replaces the phase A act(_:index:deadlineMs:)
    func observe(_ call: ObserveCall, deadlineMs: Int) -> RuntimeReply<ObserveParts>
    func act(_ call: ActCall, deadlineMs: Int) -> RuntimeReply<ActOutcome>
    func settle(_ call: SettleCall, deadlineMs: Int) -> RuntimeReply<SettleOutcome>
    func locate(_ call: LocateCall, deadlineMs: Int) -> RuntimeReply<LocateOutcome>
    func signals(deadlineMs: Int) -> RuntimeReply<Signals>
  }
  public struct RuntimeSettings { pollMs = 100; quietMs = 300; settleCapMs = 2_000; settleCapAfterNavigationMs = 5_000; challengeWaitMs = 60_000; highlightMs = 600; readCallMs = 10_000; static let standard }
  // PageDriver protocol (Ports.swift) gains, and WebKitPageDriver implements:
  var documentCounter: Int { get }   // rises on each main-frame commit, any tab
  func forwardURL() -> URL?
  func goForward(deadlineMs: Int) -> LoadOutcome
  func reload(deadlineMs: Int) -> LoadOutcome
  func rebuildActiveTab(at url: URL) -> Bool
  ```
  `UnavailableRuntime` returns `.notSent(detail: "runtime_unavailable")` for every call, so the phase A golden `StepReply.page-action-unavailable.json` does not change. `WebKitRuntime` returns `.notSent(detail: "runtime_version")` when `__ky.version` is not 1, and ends a call early with `.invalid` when `documentCounter` rises during it.

- [ ] **Step 1: Write the failing tests** (simulator):
  - `testRuntimeOnlyInAgentWorld`: after a load, `typeof __ky` is `object` in `kyaloon-agent` and `undefined` in `.page`.
  - `testObserveRoundTrip`: on `loadHTMLString` of a page with one button, `observe` returns `.value` with one element item.
  - `testVersionMismatch`: `WebKitRuntime` built with a stub source that sets `__ky.version = 2` returns `.notSent(detail: "runtime_version")` for `act`.
  - `testCallEndsOnNavigation`: a stub `act` that moves the page to a second fixture URL and never resolves returns `.invalid` in less than 1 s, and `documentCounter` rose by 1.
  - `testDocumentCounterRises`: two loads raise `documentCounter` by 2.
  - `testRebuildActiveTab`: after `rebuildActiveTab(at:)`, the active tab has a new `WKWebView`, it shows that URL, and `typeof __ky` is `object` in it.
- [ ] **Step 2: Run them and watch them fail.** Run: `cd modules/agent-browser/ios/Core && xcodebuild test -scheme AgentBrowserCore-Package -destination "platform=iOS Simulator,name=iPhone 16" -quiet`. Expected: FAIL.
- [ ] **Step 3: Implement.** `WebKitRuntime(source: String = RuntimeSource.script)`. Add the user script to the shared configuration's `userContentController` with `in: .world(name: "kyaloon-agent")`, `injectionTime: .atDocumentStart`, `forMainFrameOnly: true`. Each call runs `callAsyncJavaScript("return JSON.stringify(await globalThis.__ky.<call>(call))", arguments: ["call": <Foundation object>], in: nil, contentWorld: agentWorld)` on the main thread inside `Deadline.wait`. The `action` in the call object is `JSONSerialization.jsonObject` of `rawAction`. Decode the reply string with `ContractCoding`. Update `UnavailableRuntime` and the phase A fakes to the new protocol in this task. So that the core still builds, the default branch of `StepRunner.run` maps the four `RuntimeReply` cases to results as spec section 4 says (`.notSent` → `not_run` / `not_sent` / its detail). Task 10 adds settle, reads and the rest.
- [ ] **Step 4: Run.** Same command. Expected: PASS. Then `swift run logic-checks`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat(agent-browser): runtime injection and the typed runtime port"`

### Task 9: The observation composer

**Files:**
- Create: `.../AgentBrowserLogic/ObservationComposer.swift`, `.../logic-checks/ObservationComposerChecks.swift`
- Modify: `.../logic-checks/GoldenChecks.swift` (new cases write `golden/PageSnapshot.runtime-*.json`)

**Interfaces:**
- Consumes: `PageFacts`, `ObserveParts`, `ActRead`, `PageString` (phase A).
- Produces: `public struct IndexedRead { index: Int; read: ActRead }`; `ObservationComposer.compose(facts: PageFacts, parts: ObserveParts, reads: [IndexedRead], limits: CompositionLimits = .standard) -> PageSnapshot`. `CompositionLimits.standard`: target 8,000 units, maximum 16,000, reply 61,440 bytes.

- [ ] **Step 1: Write the failing checks.**
  - `GoldenChecks` composes the `observe.product` bridge golden into `PageSnapshot.runtime-product.json`. The existing loop in `nativeGolden.test.ts` then parses it as `PageSnapshot` (its observation text against the format 2 grammar) with no error.
  - Budget: 400 content items → content is cut from the end, `observation_meta.truncated` is true, `omitted_items` counts the cut items, a 3,000-unit read stays whole, and the observation is at most 16,000 units.
  - Content that cannot fit even when empty → `[content] unavailable reason=budget`, `fallback: 'budget'`, signals kept.
  - Two reads at indexes 1 and 3 render as two `[read]` blocks in that order, before `[signals]`.
- [ ] **Step 2: Run them and watch them fail.** Run: `swift run logic-checks` and `npm test -- src/agent/browser/nativeGolden.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** spec section 3.1 and the release 4 pruning order.
- [ ] **Step 4: Run.** Same commands. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat(agent-browser): observation composer for format 2"`

### Task 10: The step runner with the runtime

**Files:**
- Modify: `.../AgentBrowserLogic/StepRunner.swift`, `.../AgentBrowserLogic/PolicyGate.swift`, `.../logic-checks/GoldenChecks.swift`, `src/agent/browser/nativeGolden.test.ts`
- Create: `.../AgentBrowserLogic/{AppActivity,ActionRegistry}.swift`, `modules/agent-browser/golden/registry/action-registry.json` (written by `logic-checks`)
- Test: `.../logic-checks/{StepRunnerChecks,PolicyChecks,Fakes}.swift`

**Interfaces:**
- Consumes: `PageRuntime`, `RuntimeReply`, `RuntimeSettings`, `ObservationComposer`, `IndexedRead`, the `PageDriver` additions (Task 8), `StepRequest.rawActions` (Task 3).
- Produces:
  - `public struct ActionRow: Codable, Equatable { type: String; navigation: Bool; settle: String /* auto | none */; defaultDeadlineMs: Int; readKind: String? }` and `public enum ActionRegistry { static let rows: [ActionRow]; static func row(_ type: String) -> ActionRow? }`, with the 31 rows of release 4. They replace `navigateDeadlineMs`, `backDeadlineMs` and `pageActionDeadlineMs`.
  - `PolicyGate.checkNavigate(targetId:url:scope:)` also accepts a `url` with no `targetId`: https, a scope host, not a checkout route.
  - `StepRunner.init(driver:runtime:mode:clock:settings:activity:onHighlight:)`, with defaults `.standard`, a new `AppActivity`, and no highlight.
  - `public final class AppActivity { var isActive: Bool; func set(active: Bool) }`.
  - Detail strings: `challenge_wait`, `runtime_version`, `runtime_unavailable`, `phase_unavailable`, `tab_unresponsive`, `app_background`, `reload_checkout`.

- [ ] **Step 1: Write the failing checks** with a fake runtime and a fake driver:
  - Registry: `GoldenChecks` writes `golden/registry/action-registry.json`. In `nativeGolden.test.ts`, each row equals the `{type, navigation, settle, default_deadline_ms, read_kind}` of `BROWSER_ACTION_CONTRACTS`, and the two type sets are equal.
  - Deadlines: `act` for `get_text` gets `deadlineMs` 10,000 when the step has 25 s left, and 4,000 when it has 4 s left.
  - Settle: a click with `expect` → `settle` gets `poll_ms: 100, quiet_ms: 300, cap_ms: 2000`, the raw action and the `before` of the `act` reply. With `settle: 'skip'` → no settle call. For a `get_text` (registry `settle: none`) → no settle call. After a navigation commit inside the action → `cap_ms: 5000`.
  - `settle` returns `expect_failed` → the action is `no_effect` / `expect_failed`, and the rest is `after_failure`.
  - Stage change: `before.stage` `product` and a settle `stage` of `cart` → the action is `ok`, and the rest is `not_run` / `after_stage_change`.
  - Bot check: `settle` returns `challenge`, then `signals` reports `challenge: true` 3 times and then `false` → one reply, detail `challenge_wait`, timings include the wait. A challenge that never clears → one reply after 60 s past the deadline, action `ok`, detail `challenge_wait`.
  - Navigation during `act`: the fake raises `documentCounter` and returns `.invalid` → the action is `ok`, and the remaining actions are `after_navigation`. The same with `.timedOut` gives the same result.
  - `act` returns `.timedOut` for a `click` → `outcome_unknown` / `deadline`. For `get_text` → `timeout` / `deadline`. `.invalid` for a `click` with no counter change → `outcome_unknown` / `invalid_result`.
  - `act` returns `.notSent(detail: "runtime_version")` → `not_run` / `not_sent` / detail `runtime_version`, and the rest is `after_failure`.
  - Raw JSON: the fake runtime receives `rawAction` byte-equal to the action text in the request, with `selector` and `match`.
  - Reads: a `get_text` `ok` with a read → the reply's observation has `[read] index=0 kind=text`.
  - `navigate {url}` in scope → the driver loads it. Outside the scope → `scope_blocked` / `host_outside_scope`. With `/checkout` → `commit_blocked` / `cart_cta`. `go_forward` to a host outside the scope → `scope_blocked` / `host_outside_scope`. `reload` on a page in scope calls the driver. `reload` on a `/checkout` page → `not_run` / `stage_not_allowed` / detail `reload_checkout`, and the driver is not called.
  - Background: `activity.set(active: false)` during `act` → that action `outcome_unknown` / `app_backgrounded`, and the rest `not_run` / `not_sent` / detail `app_background`. A step that starts while inactive runs no action.
  - Dead tab: the runtime times out for 120 s of clock time → `rebuildActiveTab` called once when `TabRecovery.mayReload` allows, and the action is `outcome_unknown` / `no_response` / detail `tab_unresponsive` when it does not.
  - Highlight: `onHighlight` receives the `locate` rect before a `click`, and is not called for `scroll`.
  - Refs: `act` and `observe` receive `ref_base = documentCounter × 100_000`. `observe` receives `payment_hosts` from `SitePolicy`.
- [ ] **Step 2: Run them and watch them fail.** Run: `swift run logic-checks`. Expected: FAIL.
- [ ] **Step 3: Implement** spec sections 5.7 and 6 with `ActionRegistry` for `navigation`, `settle` and the default deadline. `StepRunner.observe` and the end of `step` call `runtime.observe` and `ObservationComposer.compose`. A `.notSent` or failed observe keeps the phase A `ObservationBuilder` output.
- [ ] **Step 4: Run.** Same command, then `npm test`. Expected: PASS. Commit the goldens that change.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat(agent-browser): step runner with runtime, settle, bot-check wait and recovery"`

### Task 11: Scene observer, highlight box and wiring

**Files:**
- Create: `.../AgentBrowserWebKit/{SceneObserver,HighlightOverlay}.swift`
- Modify: `.../AgentBrowserWebKit/AgentBrowserController.swift`
- Test: `.../Tests/AgentBrowserWebKitTests/SceneAndHighlightTests.swift`

**Interfaces:**
- Produces: `SceneObserver(activity: AppActivity)` observes `UIScene.willDeactivateNotification`, `didEnterBackgroundNotification` and `didActivateNotification` of the view's own `windowScene`. `HighlightOverlay.show(rect: CGRect, in: UIView, durationMs: Int)`. The controller builds `StepRunner` with `WebKitRuntime`, the overlay callback and the scene activity.

- [ ] **Step 1: Write the failing tests.** Posting `willDeactivateNotification` sets `activity.isActive` false, and `didActivateNotification` sets it true. `HighlightOverlay.show` adds one subview over the web view and removes it after the duration.
- [ ] **Step 2: Run them and watch them fail.** Run the Task 8 `xcodebuild` command. Expected: FAIL.
- [ ] **Step 3: Implement.** Also change node 12 spec rule 1.4.3 (`docs/superpowers/specs/2026-10-05-node-12-agent-browser-design.md`) to "Every wait uses a GCD timer on `DispatchTime`, never `Task.sleep`", as the phase B spec section 6 says.
- [ ] **Step 4: Run.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat(agent-browser): scene observer, highlight box and runtime wiring"`

### Task 12: Lab screen and the device check

**Files:**
- Modify: `app/(dev)/browser-lab.tsx`

- [ ] **Step 1: Extend the lab.** An action form for every phase B action of contract release 4, a JSON field for `expect`, the raw reply, and the observation text.
- [ ] **Step 2: Build on a phone.** Run: `npx expo prebuild --platform ios --no-install && (cd ios && LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pod install) && npx expo run:ios --device`. The `pod install` adds the new Swift files to the pod. Expected: the app opens, and the lab screen loads.
- [ ] **Step 3: Run the spec section 9 checks** on a live Blinkit product page that Kyaloon maps. Record each result in the PR body.
- [ ] **Step 4: Run the S1 numbers.** 30 observes on that page and 500 `signals` calls (the cheapest bridge call) in a Release build. Record p50 and p95 in the PR body. Expected: observe p50 under 500 ms, `signals` p95 at most 20 ms.
- [ ] **Step 5: Commit.** `git commit -am "feat(lab): phase B actions in the browser lab"`

### Task 13: CI and the final gate

**Files:**
- Create: `.github/workflows/agent-runtime.yml` (ubuntu: `npm ci`, `node scripts/build-agent-runtime.mjs --check`, `npx playwright install --with-deps webkit`, `npm run test:runtime`)

- [ ] **Step 1: Run every gate.** Run: `npm run typecheck && npm test && npm run build:runtime && node scripts/build-agent-runtime.mjs --check && npm run test:runtime && (cd modules/agent-browser/ios/Core && swift run logic-checks && git diff --exit-code ../../golden)`, then the Task 8 `xcodebuild` command. Expected: PASS, and no golden change.
- [ ] **Step 2: Commit, push and open the PR** to `main`, with the device results and the S1 numbers in the body.

## Unresolved questions

1. Vendored Playwright: v1.64.0 OK, or pin a newer tag?
2. Test fixtures: synthetic pages only, or also saved copies of real merchant pages (third-party HTML in the repo)?
3. The highlight box in phase B (P10), or later with node 22?
4. React 18 UMD files in `tests/runtime/pages/vendor/` (MIT, about 140 KB) for the React input test: OK?
5. Model `reload` refused on checkout, payment and cart-add pages (P15): OK, or allow it?
6. Merge order: #15 (comment ban) before phase B, or after? Both edit `StepRunner`, `Ports`, `ContractTypes`.
