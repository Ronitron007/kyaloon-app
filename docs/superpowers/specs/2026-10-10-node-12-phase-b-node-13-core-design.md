# Spec · Node 12 phase B and node 13 core: the page runtime and its bridge · 2026-10-10

- Status: draft for owner review.
- Repo: kyaloon-app.
- Inputs: node 12 spec `2026-10-05-node-12-agent-browser-design.md` (sections 4, 5, 14), contract release 4 (kyaloonAI PR #39, spec `2026-10-10-contract-release-4-design.md`), the node 13 Notion page (2026-10-01), the owner decisions below, and the page-reader spike of 2026-10-10 (section 2).
- Plan: `docs/superpowers/plans/2026-10-10-node-12-phase-b-node-13-core.md`.

## 1. Purpose and scope

Phase A gave the browser a Swift core with no code inside the page. Every page action returns `not_run` with `runtime_unavailable`, and the observation is `[content] unavailable reason=loading`. This work adds both halves of the missing piece:

- **Node 13 core** (JavaScript): the page runtime. It reads the page into the observation, gives elements refs, and runs page actions.
- **Node 12 phase B** (Swift): the bridge that injects the runtime into the private world, calls it, settles after actions, and composes the observation.

### 1.1 Owner decisions that bind this spec

| Date | Decision |
|---|---|
| 2026-10-04 | The browser does everything Minis does. Safety goes on top. |
| 2026-10-05 | Swift is the only clock for a step. A bot-check wait may run up to 60 s past the step deadline. |
| 2026-10-05 | The dead-tab limit is 120 s, as a setting. Never rebuild a tab on a checkout or payment page. |
| 2026-10-06 | MVP: one targeted purchase on Blinkit, app in the foreground, ending at payment. Alpha testers are friends and family. |
| 2026-10-10 | Plan phase B together with node 13. |
| 2026-10-10 | No order gate in the alpha. |
| 2026-10-10 | Contract release 4 comes first. Phase B codes against its action names. |

### 1.2 In scope

1. The two phase A bugs: the cancel race and the unlocked `loadUrl`.
2. The page runtime: reader, refs, stage, signals, secret-field masking, target resolution, the page actions, the read actions, and settle.
3. The bridge: injection into `kyaloon-agent`, typed calls with a version check, the composer of observation format 2, settle and the bot-check wait, the dead-tab watchdog, the scene observer, and the highlight box.
4. The native actions `navigate` by URL, `go_forward` and `reload`.
5. The build, the license notices and the tests.

### 1.3 Out of scope (later plans, before the alpha unless marked)

| Item | Where |
|---|---|
| Popups and JS dialogs (`answer_dialog`, `[dialog]`) | Phase C plan (before alpha) |
| `execute_js` in `kyaloon-scratch` and the page world, the Swift result filter | Phase D plan (before alpha) |
| Tabs (`new_tab`, `close_tab`, `list_tabs`), cookies, user agent, viewport, `fetch`, `get_location`, screenshots | Phases C and D |
| Logs and traces | Node 34 (before alpha) |
| The phone executor, the Start card and the Worker tools | Nodes 21, 22 and 14 |
| Order gates, text secret detectors, React fallback click, DOM-change summary, `signals.js` in every frame | After the alpha |

In phase B, an action from this table returns `not_run`, reason `not_sent`, detail `phase_unavailable`.

## 2. Existing solutions (look before you build)

### 2.1 The page reader: a spike on 8 real product pages

Method: a macOS WKWebView with an iPhone user agent and a 390 × 844 view, the reader injected into a private world, 12 s after load. Pages: Blinkit (2), Zepto (1), Amazon.in (2), Nutrabay, Boldfit and Avvatar.

| | Playwright `ariaSnapshot`, `ai` mode | page-agent `PageController` |
|---|---|---|
| Blinkit page with its "Get the app" dialog | The dialog, its "Continue on web" control and every ADD control | No element at all |
| DOM mutations per read | 0 | 217 to 890 (it draws highlight boxes into the page) |
| Refs across reads | Stable while the element lives | New numbers on every read |
| Full-page size | 3k to 21k tokens | 1k to 4k tokens |
| Time per read | 20 to 244 ms | 1 to 153 ms |
| Zepto | Blank (bot check) | Blank |

Decision: vendor Playwright's reader. Its full-page output needs the visible-area filter and the size budget of this spec. page-agent is rejected: it writes into the page DOM, which the node 12 rules forbid, and it missed the Blinkit dialog.

### 2.2 Harvest list

| Source | License | Take | Change |
|---|---|---|---|
| Playwright v1.64.0: `injected/src/{ariaSnapshot,roleUtils,domUtils,ariaSnapshotDistiller}.ts`, `isomorphic/{ariaSnapshot,ariaSnapshotRenderer,stringUtils,cssTokenizer}.ts` | Apache-2.0, with NOTICE | The aria tree, roles and names, visibility, the AI-mode distiller | Relative imports instead of `@isomorphic/*`. A local type in place of the `yaml` type import. Integer refs from our registry. Each change is listed in `vendor/playwright/README.md`. |
| Playwright `injectedScript.ts` (`checkElementStates`, `expectHitTarget`) | Apache-2.0 | Visible, stable, hit-test and enabled checks | Ported as functions, without the retry loop |
| page-agent `clickElement` | MIT | The W3C pointer and mouse event order | Reference only |
| browser-use `_build_search_page_js` | MIT | The text search of `extract` and `scroll_to_text` | Reference only |
| Chromium autofill patterns (subset) | BSD-3-Clause (#78 allows it) | Field labels for card, CVV, one-time code, phone, email and address | English and Hindi labels only |
| esbuild | MIT | Bundles the runtime into one string, and writes the legal comments | New devDependency |
| `@playwright/test` with WebKit | Apache-2.0 | Runs the runtime tests in WebKit with an iPhone profile | New devDependency |

Searched with no fit: a stage classifier for shop pages, a bot-check detector, and a Hindi commit-label list (node 13 Notion page, OSS scan of 2026-10-02).

## 3. Architecture

```text
StepRunner (Swift, AgentBrowserLogic)           one step: gate → act → settle → … → observe → compose
   │  PageRuntime protocol (typed bridge, version 1)
   ▼
WebKitRuntime (Swift, AgentBrowserWebKit)       callAsyncJavaScript in "kyaloon-agent", GCD deadline
   │  JSON in, JSON out
   ▼
runtime.js (src/agent/runtime, esbuild)          globalThis.__ky = { version, observe, act, settle, locate, signals }
   ├─ reader/  aria tree (vendored Playwright) → items, layers, stage, signals, fields
   ├─ act/     targets, pointer, typing, keys, scroll, reads, wait
   └─ settle   expect polling, quiet window, bot-check detection
```

### 3.1 Who writes which part of the observation

| Part | Writer |
|---|---|
| `[page]` host, path, tab, tabs, title | Swift, from `PageFacts` (as in phase A) |
| `stage=` | The runtime |
| `[view]`, `[blocking]`, `[content]`, `[offscreen]`, `[frames]`, `[signals]` | The runtime returns them as structured parts. Swift renders the text. |
| `[read]` blocks | The runtime returns each read with its action. Swift renders the blocks for the `ok` reads, in index order. |
| Budget and pruning | Swift (contract release 4, R5 order) |
| `[last]` | Node 21, as in phase A |

Swift renders, because Swift knows the final reply size, and the phase A goldens already pin the Swift renderer to the TypeScript contract.

## 4. The bridge (version 1)

The types live in `src/agent/runtime/bridge.ts` (zod) and in `RuntimeBridgeTypes.swift` (Codable). Golden replies in `modules/agent-browser/golden/runtime/` pass both. Every call takes one JSON object and returns one JSON object.

| Call | Input | Output |
|---|---|---|
| `__ky.version` | – | `1` |
| `observe` | `{ref_base, payment_hosts}` | `{stage, view?, blocking[], content, offscreen?, frames?, signals}` |
| `act` | `{index, action, ref_base, payment_hosts}` | `{status, reason?, detail?, ref_hint?, read?: {kind, lines[], truncated}, before?: {href, cart_count?, stage}}` |
| `settle` | `{action, before?, payment_hosts, poll_ms, quiet_ms, cap_ms}` | `{result: 'ok' \| 'expect_failed' \| 'challenge', ms, stage}` |
| `locate` | `{action, ref_base}` | `{rect: {x, y, width, height}}` or `{reason}` |
| `signals` | `{}` | `Signals` |

`content` is `{items[], truncated}` or `{unavailable: 'loading'}`. Items use the contract's `ObservationItem` shape. A reply that fails to decode becomes `outcome_unknown`, reason `invalid_result`, for an action that may have run, and `not_run`, reason `not_sent`, for one that did not start.

`action` is the action's JSON object exactly as the Worker sent it. Swift does not decode and encode it again, because the phase A `ActionPayload` drops the fields it does not know (`selector`, `match`, `x`, `y`, `key` and others).

`act` returns the state before the action as `before`: the URL, the cart count and the stage. Swift passes `before` to `settle`. So settle keeps no state in the page, and it still works when the action loads a new document.

`act` and `settle` get `payment_hosts`, as `observe` does. Thus the stage in `before` and in the settle reply uses the same payment rule as `observe` (ruling PB-19).

Only an action that can change the page carries `before`: `click`, `hover`, `input_text`, `select_option` and `press_key`. It carries `before` also when it returns `not_run`. A read, a scroll, `scroll_to_text`, `scroll_and_collect` and `wait_for` have no `before`, because no settle follows them (ruling PB-25).

## 5. The page runtime

### 5.1 Refs

- Swift keeps one document counter per controller. It rises on every main-frame commit in any tab. `ref_base = (counter mod 214) × 10,000,000` (ruling PB-13).
- A ref is `ref_base + n`, where `n` runs from 1 to 9,999,999 in each document. The highest ref is 2,139,999,999, below the contract `Ref` limit of 2,147,483,647. The bridge schema accepts only a base that is a multiple of 10,000,000.
- The runtime keeps the first `ref_base` it receives in each document. A page that the back-forward cache restores keeps its old base, so its refs stay unique.
- Refs are lazy. An element gets its number when `observe` puts it in the reply as an element item, or when a read such as `find_elements` lists it. An element that the reader sees but does not put in a reply uses no number.
- The runtime registry (`RefRegistry`) keeps the map from element to ref in the private world, in a `WeakMap`. Nothing goes into the page DOM. A ref stays the same between reads while the element lives.
- When a document has used all 9,999,999 numbers, the reader does not throw. A new element that gets no number goes into the reply as a `text` item with its name and no ref. When its name is empty, it gives no item.
- A ref from an earlier document matches nothing and returns `not_run`, reason `ref_unknown`. Without the base, ref 12 of the old page could hit a different element on the new page.
- The counter wraps after 214 commits. Thus a base comes back after 214 documents, and a ref from that many documents earlier can match again.

### 5.2 Reading the page

1. Run `generateAriaTree(document.body, {mode: 'ai', boxes: true})`.
2. Find the blocking layers: an element with role `dialog` or `alertdialog`, `aria-modal="true"`, or a fixed layer that covers at least 30 % of the viewport. A fixed element with `pointer-events: none` is not a layer, because a tap goes through it to the page. A fixed element that holds more than half of the elements of the page is a scroll-lock wrapper, not a layer, unless it has role `dialog` or `alertdialog` or `aria-modal="true"` (ruling PB-14). At most 8 layers, 30 items each. The kind comes from the first rule that matches:
   - `app_wall`: its text matches an app-download phrase ("Get the app", "Download the app", "Continue on web" and Hindi forms).
   - `banner`: it covers under 20 % and touches the top edge or the bottom edge, not both.
   - `bottom_sheet`: it touches the bottom edge, not the top edge, and covers under 60 %.
   - `modal`: it is centered.
   - `overlay`: any other layer.
3. Items: nodes whose box meets the viewport, in reading order. A node inside a blocking layer is an item of that layer. Any other node is a `[content]` item. A text string uses the box of its own text nodes, not the box of the node that holds it. Thus a text far below the fold counts in `offscreen`, also when the box of its parent meets the viewport. The rules (rulings PB-14 and PB-17):
   - A node goes into the reply only when a hit test at the center of its visible part reaches it or its child. This applies to `[content]` items and to layer items.
   - A node that takes no pointer events skips the hit test, because a hit test never returns such a node. It is hidden only when a blocking layer covers its center.
   - A "marked" node is a node that Playwright marks for a ref: a visible node that takes pointer events. Only a marked node can become an element item.
   - A marked control (button, link, checkbox, radio, switch, tab, menu item, option or tree item) is an element item. Its name is its accessible name, else its text. When this name has 1 to 120 units, only the controls and fields inside the control follow. Else all the content of the control follows, but inside it only controls and fields can become element items.
   - A marked field (textbox, search box, combobox, spinbutton, slider, input or text area) is an element item.
   - A marked text-only node is a `generic` element item, named by its text, when it is a `generic` node or has a pointer cursor. Any other text-only node gives a `text` item. Blinkit's ADD control is a text-only `div` with a pointer cursor.
   - A marked node that holds other nodes is a `generic` element item when it has a name, or when it has a pointer cursor and no element item inside it. Its item comes before the items inside it. An unnamed container without a pointer cursor gives no item, because it carries nothing that the model can use.
   - An element item with a role outside the contract `Role` list gets the role `generic`, for example `option`, `treeitem` or `navigation`. Exceptions: `searchbox` becomes `textbox`, and `menuitemcheckbox` and `menuitemradio` become `menuitem`.
   - A layer root never becomes a `generic` item. A layer root is a dialog node (role `dialog` or `alertdialog`, or `aria-modal="true"`), also inside another layer, or the root element of a fixed layer. Its `[blocking]` line carries it. When it holds only text, its text is a `text` item. A layer root that is itself a control, a field or an image keeps its item.
   - A heading outside a control is always a `heading` item. A heading inside a control is part of the name of the control and gives no item of its own (ruling PB-14, amended). Exception: when the name of the control is empty or longer than 120 units, the content of the control follows, and a heading in it is a `heading` item.
   - An image is an `img` item with its name. A marked image with a pointer cursor, outside a control, is an `img` element item.
4. Field class for every textbox, spinbutton and combobox (section 5.4). The item carries `field`. An `input` or a `textarea` also carries `value`, read live when the reader runs. The value of a field (a text input, a number input, a select) never goes into the name of another element (vendored change 11), and the aria tree holds no value of an input or a text area (vendored change 12). A select of a secret class sends no option list and no `options` count.
5. `fresh` (the `*` before a ref): the reader first saw the element after the previous `observe` of the same document. A scroll that brings a known element into view does not mark it, although the element can get its number only then (lazy refs, 5.1). The first `observe` of a document marks no element, so a new page is not all stars.
6. Offscreen: the counts of items above and below, and up to 5 headings below as landmarks.
7. Frames: each cross-origin iframe with its origin, a class (`payment` for the node 12 payment hosts, `login` for Google and Apple sign-in hosts, `challenge` for Cloudflare and AWS WAF, else `other`) and its coverage. A hidden frame and a frame under 10 px on one side (a tracking pixel) are left out. At most 10: payment frames come first, then challenge, login and other, so the cut never drops a payment frame or a challenge frame. Swift sends the payment hosts in the `observe` call (`SitePolicy` in Swift), so the list has one source. A payment host wins over the fixed lists. The reply has no `frames` part when there is no frame.
8. View: screen index, screen count, viewport size, scrolled percentage.
9. Strings: replace `<` with `‹` and `{` with `｛`, cut labels at 120 units and text at 300 units on a valid Unicode boundary (contract 11.2).

### 5.3 Stage and signals

Stage rules, first match wins: `challenge` (the challenge signal) → `payment` (a payment host, or a card, CVV or UPI PIN field) → `confirmation` (order-placed text on an order or success URL) → `login` (a password or one-time-code field, or a phone-login form) → `address` → `slot` → `cart` (`/cart`, `?cart=open`, or a cart heading with lines) → `product` (one product heading, a price and an add control, or a product URL pattern) → `listing` (three or more add controls with prices) → `search` → `account` → `unknown`. Blinkit and Zepto URL patterns sit in `reader/siteHints.ts`. Node 15 site policies replace them later.

The rules of the code (Task 5):
- The page is a payment host when the main frame host or a shown cross-origin frame is on the list that Swift sends.
- `address`: an address line 1 field, or two of pincode, city, state and address line 2. A pincode field alone is no address form.
- A phone-login form is a phone field with a log in, sign in or sign up word in the same block (up to 5 levels up), on a page with no address field.
- A cart heading is a real heading element (`h1` to `h6`, or `role="heading"`) that starts with cart or basket, is present, and has at least two prices in the block above it (up to 6 levels) that does not say the cart is empty.
- A product heading is a present, non-empty `h1` that is not a cart title. `product` needs exactly one of them and one or two priced add controls (the second is a sticky copy). Three or more priced add controls give `listing`. A URL hint for `product`, `listing` or `search` outranks the counts.
- An add control is a button, a link or an element with a pointer cursor, whose text is Add, Add to cart, Buy now or the like. It is priced when the nearest block that holds a price holds no other add control (up to 6 levels).
- Present: a pinned element (fixed or in a bar) must meet the viewport, so a parked drawer does not count. An element in the page flow counts at any height, but not when it sits beside the viewport.

Signals in phase B: `cart_count`, `price_inr`, `out_of_stock`, `challenge`, `login_wall`, `otp_prompt`, `location_prompt`, `app_wall`. The others stay absent. A flag is present only when it is true. `challenge` is true for a Cloudflare page (the title "Just a moment…", or a `challenges.cloudflare.com` frame on a page with under 400 units of body text) or an AWS WAF page (a script from `awswaf.com` and under 100 units of body text). A normal page with a Turnstile widget or an AWS WAF script has more text, so it is no challenge.
- `cart_count` (0 to 999): the first visible text that names the cart, with its block of up to 100 units, gives "N items", "Cart (N)", "Cart N" or an empty-cart text (0). A parked drawer counts, because its text is still true.
- `price_inr`: on a page with one product heading and at most two priced add controls, the first price in the nearest block above the title that has a price, with no line-through (the MRP) and not in a pinned bar (a cart total). It has at most two decimals and at most 1,000,000.
- `out_of_stock`: out-of-stock text (Out of stock, Sold out, Currently unavailable, Notify me when…) within one screen of the product heading, or, on a page with no heading, on a page with no add control. A sold-out card far from the title does not count.
- `login_wall`: a password field, or a phone-login form. `otp_prompt`: a one-time-code field.
- `location_prompt`: location-prompt text (Detect my location, Select delivery location, Enter pincode…) inside a blocking layer. A header link does not count.
- `app_wall`: a blocking layer of the kind `app_wall`. In `observe`, the signal follows the kinds of the `[blocking]` layers that the reply shows.

### 5.4 Fields and secrets

- Secret classes (contract `SECRET_FIELD_CLASSES`): `password`, `otp`, `card`, `cvv`, `upi_pin`, `pan`, `aadhaar`. A field gets a class from `type`, `autocomplete`, `inputmode`, `maxlength` groups, and its name, id, label and placeholder.
- Order of the class rules, first match wins: type `password`; the secret `autocomplete` tokens (`one-time-code`, every `cc-*` token, `*-password`); the secret words of the text (UPI PIN, CVV, one-time code, Aadhaar, PAN, card, password); a row of four or more boxes with `maxlength="1"` (`otp`); the other `autocomplete` tokens; type `search`; the other words (pincode, search, phone, email, coupon, quantity, address lines, city, state, name); type `tel` or `email`; else `other`. Every secret rule comes before every other rule, so a doubt gives a masked value. A bare "PIN" is a `pincode` at `maxlength` 6, else a `upi_pin`. Every `cc-*` token other than the CVV one (the expiry date, the name on the card) is a `card`. A hint with "code" and a word for a code that was sent, received or must be verified (and the Hindi forms) is an `otp`, unless the hint names a coupon, a promo, a referral or the like.
- The label words are a subset of the Chromium autofill patterns (BSD-3-Clause), in English with Hindi additions. The notice is in `reader/fields.ts`.
- The value of a secret field is `{{secret}}` when it is not empty or when the browser filled it. An empty secret field has the value `""`. A `password` field never shows a value. The runtime reads the value live, so a value that a script or the browser set is masked as well. A field that is not secret shows its value (an empty field shows `""`). A select of a secret class (for example a card expiry month or year) shows `{{secret}}` when an option other than the empty placeholder is chosen, else `""`, and sends no option list. A select of another class, and a field that is not an `input` or a `textarea`, have no value.
- `input_text` into a secret field or a `search` field returns `not_run`, reason `field_not_allowed`. The user types secrets in a handoff (#71, #73). Site search stays forbidden (#32).
- `select_option` into a select of a secret class (for example a card expiry, class `card`) also returns `not_run`, reason `field_not_allowed` (ruling PB-24).
- `press_key` returns `not_run`, reason `field_not_allowed`, when its default action changes the value of a field of a secret class: ArrowUp or ArrowDown on a secret select, Backspace or Delete in a secret text field or a secret editable element. A key that does not change the value (Enter, Tab, Escape, and Page Up, Page Down, Home and End on the page) stays allowed (ruling PB-26).
- These refusals come before anything moves: the page does not scroll for a refused action.

### 5.5 Targets and actionability

- `ref`: the registry element. `selector` with `match`: the first element of `querySelectorAll` whose visible text contains `match`; none gives `selector_none`. `x`, `y`: `elementFromPoint`; outside the viewport gives `point_outside`.
- Before an action on an element: scroll it into view (center) when it is not fully visible, then check that it is visible. The scroll centers the element only on the axis where it is not fully visible, so the page never moves sideways for an element that is already in view (ruling PB-27).
- A pointer action (`click`, `hover`) also checks that the element is stable for 2 animation frames and not covered. `click` also checks that the element is enabled. A covered element returns `not_run`, reason `covered`, with `ref_hint` when the cover has a ref (ruling PB-23).
- `input_text`, `select_option` and `press_key` act on the element itself and send no pointer event, so they have no cover check. `input_text` checks that the element is enabled and editable. `select_option` checks that it is enabled.
- An element still outside the viewport after the scroll gets its events anyway and the detail `offscreen_target` (the Zepto cart drawer case).

### 5.6 Actions

| Action | Method |
|---|---|
| `click` | `pointerover`, `pointerenter`, `mouseover`, `mouseenter`, `pointerdown`, `mousedown`, focus, `pointerup`, `mouseup`, `click`, at the element center. Detail `method:pointer`. |
| `hover` | `pointerover`, `pointerenter`, `mouseover`, `mouseenter`, `mousemove`. CSS `:hover` does not start. |
| `input_text` | Focus, the native value setter, then `input` and `change`. If the value does not stay, `execCommand('insertText')`. Still not equal: `no_effect`, reason `no_change`, detail `value_reverted`. |
| `select_option` | Native select only: the option whose visible text matches, then `input` and `change`. A missing option gives `option_missing`. |
| `press_key` | `keydown`, `keyup` on the focused element (or the target after focus), then the default action: Enter in a form field calls `requestSubmit()`, Enter or Space on a button or link calls `click()`, Tab moves the focus, Backspace and Delete edit the value, arrows change a select, and Page Up, Page Down, Home and End scroll. |
| `scroll` | By 90 % of the viewport times `screens`, or the target into view. |
| `scroll_to_text` | The first visible text match into view. None gives `text_not_found`. |
| `wait_for` | Polls every 100 ms up to `timeout_ms`. `dom_stable` means no mutation for 300 ms. Timeout gives `timeout`, reason `wait_expired`. |
| `get_text`, `get_readable`, `find_elements`, `get_page_info`, `extract`, `scroll_and_collect` | Return a read: kind, lines of at most 300 units, total at most 6,000 units, and the count of cut units. `find_elements` gives refs to the elements it lists. |

### 5.7 Settle

After an action whose registry row has `settle: 'auto'`, unless the action has `settle: 'skip'`:
1. Swift calls `settle` with the settings: poll 100 ms, quiet 300 ms, cap 2,000 ms, or 5,000 ms after a navigation commit.
2. With `expect`: `ok` as soon as the expectation holds, `expect_failed` at the cap. The action then reports `no_effect`, reason `expect_failed`.
3. Without `expect`: `ok` after 300 ms with no DOM mutation, or at the cap.
4. `challenge`: Swift polls `signals` until `challenge` is false, at most 60 s, past the step deadline. The action detail is `challenge_wait`.
5. Without `before` (the new document arrived before `act` replied): `url_changes` holds, and `cart_count_delta` gives `expect_failed`.
6. Stage change: when the stage from `settle` differs from `before.stage`, the remaining actions are `not_run`, reason `after_stage_change` (node 12 spec 4.1, the stop rule).

## 6. Swift

- **Phase A fixes.** One locked section checks for a cancel and marks the action as started. `loadUrl` takes the step lock and returns `busy` while a step runs.
- **Injection.** One `WKUserScript` with the runtime source, at document start, main frame only, in `WKContentWorld.world(name: "kyaloon-agent")`. The runtime source is a generated Swift file, `RuntimeSource.generated.swift`, so SwiftPM tests and the CocoaPods app build read it the same way, with no resource bundle.
- **Version check.** The first call on each document reads `__ky.version`. A mismatch gives `not_run`, reason `not_sent`, detail `runtime_version`.
- **Calls.** `callAsyncJavaScript` on the main thread, raced against `Deadline` from the runner's queue. A read call has 10 s, capped by the step.
- **Native actions.** `navigate` by URL (scope check and checkout-route block, as phase A does for targets), `go_forward` and `reload` (15 s). `go_forward` checks the scope of the forward URL, as `go_back` does. `reload` follows `TabRecovery.mayReload`: on a checkout, payment or cart-add page it returns `not_run`, reason `stage_not_allowed`.
- **Action JSON.** `ContractCoding.decodeStep` keeps the JSON text of each action as sent (`StepRequest.rawActions`). `WebKitRuntime` passes it to the runtime as an object.
- **Registry.** `ActionRegistry.swift` copies the release 4 registry fields that Swift uses: navigation, settle, default deadline and read kind. A golden from `logic-checks` and a vitest check keep it equal to `BROWSER_ACTION_CONTRACTS`.
- **Signals.** The Swift `Signals` type, empty in phase A, gets the eight phase B fields.
- **Composer.** `ObservationComposer` renders format 2 from `PageFacts`, the runtime parts and the step's reads, and prunes to the budget in the release 4 order: content static text from the end, content elements from the end, landmarks, then read text. Target 8,000 units, maximum 16,000. The whole reply stays under 60 KiB, which leaves room for node 21's `[last]` within the 64 KiB result cap.
- **Dead-tab watchdog.** A tab whose runtime has not answered for 120 s is rebuilt on its last committed GET page, when `TabRecovery.mayReload` allows it. Otherwise the action is `outcome_unknown`, reason `no_response`, detail `tab_unresponsive`, and the tab stays as it is.
- **Scene observer.** On `willDeactivate` or `didEnterBackground`, the running action ends as `outcome_unknown`, reason `app_backgrounded`. No new action starts until `didBecomeActive`. Spec rule 1.4.3 becomes "a GCD timer on the steady clock (`DispatchTime`), never `Task.sleep`".
- **Highlight box.** Before `click`, `input_text`, `select_option`, `hover` and a `press_key` with a target, Swift calls `locate` and draws a native box over the rect for 600 ms. Nothing goes into the page DOM.

## 7. Rules and their reasons

| Rule | Reason |
|---|---|
| The runtime never writes into the page DOM. | The DOM is shared. Bot detectors see marker attributes, and a page can move a marker to redirect a click. |
| Refs carry the document base. | An old ref must never hit an element on a new page. |
| Secret values are masked inside the page, before the reply leaves it. | A secret that reaches the model or a log cannot be recalled. |
| Swift renders and budgets the observation. | Swift knows the reply size, and the goldens pin it to the contract. |
| Settle and wait times come from Swift. | Swift is the only clock for a step (owner, 2026-10-05). |
| The runtime runs only in `kyaloon-agent`. | Page code and model scripts cannot replace `__ky` there (shown 2026-10-05). |
| No tab rebuild on a checkout or payment page. | A reload there can start a payment transaction and lock the cart (owner, 2026-10-05). |

## 8. Tests

| Level | Tool | Covers |
|---|---|---|
| Pure TypeScript | vitest (node) | Bridge schemas against the goldens, string sanitizing against the contract's `sanitizePageText`, field-class rules, stage rules on facts |
| Runtime in WebKit | `@playwright/test`, WebKit, iPhone 14 profile, synthetic fixture pages | Every action, settle, refs, layers, stage, signals, masking, budgets |
| Swift logic | `swift run logic-checks` | Composer and budget, the step runner with a fake runtime, the two phase A fixes, the bot-check wait, the scene rules, bridge goldens |
| Swift and WebKit | `xcodebuild test` on a simulator | Injection in the private world, isolation, a real round trip on a fixture page, the dead-tab watchdog |
| Device | The lab screen on a real iPhone | Section 9 |

Fixture pages are synthetic copies of the structures seen in the spike: a Blinkit-like product page with `div` ADD controls and an app-download dialog, a cart drawer parked off screen, a phone and one-time-code login, a React 18 controlled input, a native select, a covered button, and a challenge page.

## 9. Done when

1. All tests of section 8 pass in CI.
2. On a real iPhone, in the lab, on a live Blinkit product page that Kyaloon maps:
   - `observe` shows the app-download layer with a "Continue on web" ref;
   - a click on it removes the layer;
   - a click on ADD with `expect: {kind: 'cart_count_delta', delta: 1}` returns `ok`;
   - `get_text` and `find_elements` return reads.
3. Spike S1 numbers on that iPhone: `observe` p50 under 500 ms, an empty bridge call p95 at most 20 ms.

## 10. Decisions made in this spec (for review)

| ID | Decision | Rejected |
|---|---|---|
| P1 | Vendor 8 Playwright files at v1.64.0 | page-agent (DOM writes, missed the dialog); the 328 KB prebuilt Playwright script (230 KB unused, private constructor, no way to change refs) |
| P2 | Refs `ref_base + n` with a per-controller document counter | Refs that restart at 1 on each page |
| P3 | The runtime returns structured parts, and Swift renders the text | The runtime renders the text, so the budget logic would sit in two places |
| P4 | One script in the main frame, no `signals.js`, no message handler in phase B | A script in every frame, and a handler that nothing uses yet |
| P5 | The runtime source as a generated Swift string | A resource bundle, which needs different lookup code in SwiftPM and CocoaPods |
| P6 | Settle: poll 100 ms, quiet 300 ms, cap 2 s, 5 s after a navigation, as settings | The node 13 page numbers (400 ms quiet, 3 s cap): slower steps, with no evidence that they are needed |
| P7 | No DOM-change summary, no React fallback, no text secret detectors in phase B | Building them before the alpha shows a need |
| P8 | Stage hints for Blinkit and Zepto in the runtime until node 15 | Waiting for node 15 |
| P9 | Playwright Test with WebKit for the runtime tests | Simulator tests only, which cost macOS CI minutes |
| P10 | The scene observer and the highlight box in phase B | Deferring them to node 24 and node 22 |
| P11 | Pass each action's JSON to the runtime unchanged | Add every release 4 field to `ActionPayload`: 31 types, and the snake-case key conversion changes header names such as `Content-Type` (phase D `fetch`) |
| P12 | A Swift copy of the registry, checked by a golden | A registry JSON file from kyaloonAI, which needs another contract release |
| P13 | Stateless settle: `act` returns `before`, Swift passes it on | A record in the page per action index, which a new document erases |
| P14 | Swift sends the payment hosts in `observe` | A second host list in the runtime that can drift |
| P15 | A model `reload` follows `TabRecovery.mayReload` | Reload on any page: a load of Blinkit `/checkout` started a payment transaction and locked the cart (probe, 2026-10-05) |
