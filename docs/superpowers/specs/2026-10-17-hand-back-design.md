# Control hand-back for chore handoffs

Date: 2026-10-17. Stacked on PR #29 (mode generation counter), on PR #27 (node 22 UI). Source: the owner direction of 2026-10-16 in `2026-10-16-control-hand-back-design.md` (copied into this folder from the local branch `abhay/node-21-demo`). Where the two documents differ, this document wins. The decision trail is in `docs/superpowers/trails/2026-10-17-hand-back/`.

## Problem

After a login handoff, the page stays in user mode until the user taps Resume. Three live Blinkit runs on 2026-10-15 had no Resume path and failed with `refused_user_control`. Node 22 adds the Resume button, but the owner wants more: after a chore, the agent takes the page back by itself (owner, 2026-10-16).

The demo did this in JS with a 1 s loop: `resume()`, then `observe`. That loop cannot move to node 22 as it is:

1. `resume()` calls `endEditing(true)`, so each probe closes the keyboard of a user who types an OTP.
2. Native sends no event for a touch in user mode. The demo idle of 2.5 s was "2.5 s since the flip", not "no touch for 2.5 s".
3. A `resolved` outside the ask-owned resume breaks node 22 property (a) (invariant 3, row M7).
4. The page reader never sets `agent_block` or `identity_check`. The demo read an identity check as done at once.
5. The demo parsed `getMode` as a bare mode. Since PR #29 it is a stamp.

## Usage (caller's view)

> A resolve ask of kind login, otp, captcha or location returns the page by itself. The user taps Take over as today and does the chore. While the ask is `taken_over`, the store reads chore facts on the phone each second. The read gives seven booleans and presence facts, never page text. The phone first sees the block, then sees it clear. After 3 s of clear reads, with the user idle for 2.5 s and the keyboard down, the model taps Resume for the user. The banner counts "The agent continues in N s" and offers Keep control. Payment, another app, Keep control and an open control panel stop the return. Nothing from the read leaves the phone.

The model test reads like this:

```ts
const d = driver(heldLogin())
d.read(facts({ login_wall: true }), 1_000)
d.read(facts({}, { idleMs: 3_000 }), 2_000)
d.read(facts({}, { idleMs: 6_000 }), 5_100)
expect(d.effects()).toEqual([{ type: 'resume', seq: d.modeSeq(), quietMs: 2_500 }])
d.send({ type: 'mode_replied', seq: d.modeSeq(), reply: agentAt(d.gen() + 1) }, 5_120)
expect(d.answers()[0]).toMatchObject({ tool: 'request_handoff', outcome: 'resolved' })
```

## Shape

### The device read: `readChore`

One new native call. It is device-only and reads in any mode. It never changes the mode and never moves ref state.

| Field | Source |
|---|---|
| `facts.login_wall`, `facts.otp_prompt`, `facts.challenge`, `facts.location_prompt` | `__ky.signals()` in the page runtime |
| `facts.login_stage`, `facts.payment_stage` | `readStage()` with `SitePolicy.paymentHostSuffixes` passed in the call |
| `facts.modal_open` | The page runtime: a visible open modal (`[aria-modal="true"]`, `[role="dialog"]`, `dialog[open]`) |
| `idle_ms` | Native: time since the last touch on the web view, the last scene activation, or the last mode change, whichever is newest |
| `active` | Native `AppActivity` (the scene is active) |
| `keyboard` | Native keyboard show and hide notifications |
| `loading` | `webView.isLoading`, read on the main thread |

- The seven fact names have one home: `CHORE_FACTS` in a runtime leaf module. The runtime builds the object from it, and the app parses it with it. Swift passes `facts` through as a JSON object and keeps no list of names.
- The call runs on the `work` queue. The presence fields are read in one `DispatchQueue.main.sync` block. It takes no `StepRunner` occupant, so it never makes a client `observe` or `step` fail `busy`.
- No current controller gives `no_view`. A runtime that does not answer gives `failed`. The model reads both as "cannot verify".
- The recognizer stamps the presence time on every touch, before its agent-only mode guard.
- `ChoreRead` never goes into a frame, an effect payload, a trace or a log line.

### The conditional resume

`resume` gains one optional input, `{"quiet_ms": n}`. With it, the native call checks on the main thread, in one block, that `idle_ms >= n`, the keyboard is down and the scene is active. If a check fails, it returns the current stamp and changes nothing: no `endEditing`, no mode change. Without the input, `resume` works as today. There is one resume call, not two.

### The model owns the hand-back

`AgentUiState` gains one record, `chore: ChoreWatch | null`, and a counter `choreSeq`.

```ts
export type ChoreStep =
  | { readonly kind: 'watching' }
  | { readonly kind: 'settling'; readonly doneSince: number }
  | { readonly kind: 'returning'; readonly seq: number }
  | { readonly kind: 'kept' }
  | { readonly kind: 'spent' }

export interface ChoreWatch {
  readonly key: AskKey
  readonly rule: ChoreRule
  readonly step: ChoreStep
  readonly witnessed: boolean
  readonly reading: number | null
  readonly readAt: number | null
  readonly last: ChoreFactsRead | null
}
```

- `CHORE_RULES` maps every resolve kind, typed over `HANDOFF_FAMILY`, so a new kind fails the build:
  - login: `login_wall`, `otp_prompt`, `login_stage`, `modal_open`
  - otp: `otp_prompt`, `modal_open`
  - captcha: `challenge`
  - location: `location_prompt`
  - identity_check, cart_cta, stuck: `null` (they wait for a tap)
- Done: the read is a fact read, every block fact of the rule is false, and the page is not loading.
- Witness: done counts only after a read in this hold saw a block fact true. A block that the reader cannot see gives no automatic return. The user taps Resume as today.
- Settle and idle: return when done holds from `doneSince` for 3 s, `idle_ms >= 2500` on the newest read, and no guard holds.
- One normalization pass, `choreKept`, runs after every row, before `handedBack` and `startsSent`:
  - The record exists if and only if a resolve ask with a rule is `taken_over`. A new key opens `watching` with `witnessed = false`.
  - When a read is due (1 s after the last read, step `watching` or `settling`, no read in flight, `modeCall === null`), it emits `read_chore{seq}`.
- The automatic return calls the existing `choose(state, key, 'resume', at)` and adds `quietMs: 2500` to the `resume` effect. The mode call owner stays `{kind:'ask', key, choice:'resume'}`, so property (a) holds as written.
- A reply to the automatic resume:
  - judged `agent` and confirmed: M7 answers `resolved`, and the ask goes.
  - judged `user` (a refusal by the quiet check, or a newer touch): step `watching`, and no `browser_not_ready` notice.
  - `no_view` or `failed`: step `spent`. The M8 notice shows, and the Resume button stays. No second automatic attempt in this hold.

### Guards

`choreGuardOf(watch, state)` returns `'payment' | 'away' | 'keyboard' | 'kept' | null`.

- `payment`: the newest read has `payment_stage`, or the task status of the ask chat is `at_payment` or `user_paying`.
- `away`: the newest read has `active: false`. The native idle restarts when the scene becomes active again.
- `keyboard`: the newest read has the keyboard up. The native `quiet_ms` check refuses on the same rule, so the model and the native agree. A field that keeps focus after a submit blocks the return, and the user taps Resume.
- `kept`: the user tapped Keep control. It lasts until the ask ends. Resume still works.

A guard moves `settling` back to `watching`. It does not end the watch.

### The clock

The model has no timer. Events carry `at`. A selector `choreWakeAtOf(state)` gives the next time a read is due, or null. The store keeps one timer. After each `apply`, it arms the timer to that time. The timer sends `{ type: 'clock' }`. The model decides only on a fresh `chore_read`, never on the clock.

### The banner

`bannerOf` gives the ask banner one more field, `handBack: HandBackView | null`:

- `watching`: no line, Keep control shown.
- `countdown{seconds}`: "The agent continues in N s." and Keep control.
- `kept`: "You keep control. Tap Resume when you are done."
- `returning`, `spent`: no line, no Keep control.

The countdown seconds come from `doneSince + 3000 - now`. The banner view already wakes on a timer (`bannerWakeIn`), so it adds the next whole second to that wake.

Changed on 2026-10-18 by `2026-10-18-control-circle-design.md`: the banner is gone. The countdown shows in the dock label, whose button becomes Keep control. The kept line shows in the dock label as "You keep control." with Resume. The dock view wakes on `dockWakeIn`, which adds the next whole second of the countdown. The control panel keeps the long kept line and Keep control while a watch exists.

### Logging

The store logs `agent_ui.auto_resume` with the ask key and the seq when the automatic return opens, and `agent_ui.keep_control` when the user taps it. These lines hold no fact from the read.

## Decisions

| ID | Decision | Why |
|---|---|---|
| HB-D1 | The node 22 pure model owns the hand-back in `ChoreWatch`. The store feeds reads and a clock. | One owner of `modeCall` and of every safety rule. Fast-check tests it. |
| HB-D2 | An automatic return is `choose(key, 'resume')` with `quietMs`. | Property (a), invariant 3 and M7 hold with no change. |
| HB-D3 | Chore facts come from the device-only native read `readChore`. No mode flip. | `resume()` closes the keyboard, and a withheld page has no signals. |
| HB-D4 | `resume` takes an optional `quiet_ms` and checks idle, keyboard and scene on the main thread before it flips. | It closes the race between the read and the flip, and a refusal closes no keyboard. |
| HB-D5 | `CHORE_FACTS` in one runtime leaf is the only list of fact names. Swift passes `facts` through. | No hand-synced list across TS, the runtime and Swift. |
| HB-D6 | Witness, then clear. `identity_check`, `cart_cta` and `stuck` have no rule. Captcha reads `challenge` only. | The reader sets no `agent_block` and no `identity_check`. "Cannot verify" is not "done". |
| HB-D7 | Settle 3 s, idle 2.5 s, read every 1 s. | The owner text is "Agent resumes in 3 s". The idle rule is from the owner direction. |
| HB-D8 | Guards: payment (read fact or task status), away (native scene), keyboard (up), Keep control. Changed on 2026-10-18 by `2026-10-18-control-circle-design.md` (CC-R18): a fifth guard, `panel`, holds while the control panel is open. Its close starts the settle again. | Rule 5 of the owner direction. The model and the native `quiet_ms` check use the same keyboard rule (review item 1). |
| HB-D9 | A refused or overtaken automatic resume goes back to `watching` with no notice. A failed one ends automatic return for the hold. | No loop, and no false error for a touch. |
| HB-D10 | Rule 4 (a 4 s return after a stray touch) is not ported to the free hold. | Node 22 blocks stray touches in the Watch and hidden frames (`pointerEvents: 'none'`). Every free hold starts from a tap. |
| HB-D11 | The 60 s call hold is not in this PR. It follows in its own PR (`2026-10-18-call-hold-design.md`). | During a chore hold the client waits in `answer()`, so no step arrives. |
| HB-D12 | Invariant 11 of the node 22 spec now reads: the UI reads no page content. It reads only the device-only booleans and presence facts of `readChore`, and nothing from that read leaves the phone. | D51 holds. The old wording forbade any read. |

## Synthesis decision

Three Opus designs ran on 2026-10-17: the node 22 model owns the hand-back (A), the node 21 client owns it (B), Swift owns it (C). An Opus cross-judge scored them on six criteria and picked A. The lead agreed.

- Base A: one owner, every node 22 property kept, pure and tested with fast-check.
- From C: the conditional resume (HB-D4) and the payment hosts in the read.
- From B: the native scene state in the same read, in place of a new JS app-activity source.
- From the judge: the log lines and no `occupant` claim for the read. The judge also proposed an 8 s bound on a stuck keyboard. The review removed it, because the native check has no such bound and the two disagreed (see Implementation reconciliation).
- Rejected from B: the client-side machine (two owners of one held chore) and the call hold in this PR.
- Rejected from C: the Swift watcher and its timer (rules outside fast-check, guards split across two languages) and the change to how the recognizer fails.

## Tradeoffs accepted

- We accept one state change per second while a chore is held, in exchange for a model with no timers.
- We accept about 12 native and runtime files, in exchange for no mode flip and no closed keyboard.
- We accept that a chore the reader cannot see needs a Resume tap, in exchange for no `resolved` on an unfinished chore.
- We accept that closing a login dialog without a login also reads as done. The agent then sees the login page again and asks again.
- We accept that a long drag counts from its start, because the recognizer stamps `touchesBegan` only.
- We accept that `user_ms` of an automatic answer includes the countdown, and that the Worker cannot tell it from a tap. A contract field would need a release.

## Implementation reconciliation

Accepted by the lead on 2026-10-17, after the build, the device run and the independent Opus review.

- `readAt` is a number from the moment the watch opens, not null. A read on the take-over reply would break existing `toEqual([])` tests.
- A read leaves only on a `clock` event. The store timer fires at the due time, so the cadence is the same.
- The countdown is not a field of `bannerOf`. The layer reads `handBackOf(state, key)`, because existing tests compare `bannerOf` exactly. The view gets `endsAt` and counts the seconds. It never shows less than 1 s.
- The countdown ends at the later of the settle end and the idle end of the newest read. Before this fix, a user who still touched the page saw "1 s" until the idle ended.
- The two log lines run in Release builds too. They carry only the ask key and the seq.
- Swift has a new error, `no_runtime`, when the page script does not answer. The TS parse maps it to `failed`.
- Review item 1: the keyboard blocks with no time bound (HB-D8).
- Review item 2: the banner keeps one line of fixed height while a watch exists, so the page does not move when the countdown shows. Since 2026-10-18 the dock sits over a page of one fixed rect, so no line can move the page, and `handBackLineOf` is gone. The rule moves to the control panel: while a watch exists, the panel keeps one hand-back row of fixed height and keeps Keep control in its footer slot, so the footer does not move under the finger (control circle CC-R15).
- Review item 3: a seventh fact, `modal_open`, blocks login and otp. A spinner between the phone step and the OTP step no longer reads as done. Because `modal_open` is a block fact, a visible modal alone also counts as the witness for a login or otp hold. So a login dialog that the reader does not name as a login wall still gets an automatic return after it closes.
- Known gaps, accepted:
  - A hardware keyboard sends no keyboard notification. While the user types in a chore field, its block fact stays set, so no return happens.
  - A Keep control tap that comes after the read that opened the automatic resume does nothing. The log shows `accepted: false`.
  - The page reader runs a full signals read each second during a hold. The signals read measured p95 4.2 to 6.8 ms on a live Blinkit page.

## Out of scope and follow-ups

- The 60 s call hold (owner rule 4, second half) follows in its own PR. Its spec, `2026-10-18-call-hold-design.md`, puts it after `active.claim` in `runStep`, outside `native()`. CH-D5 there explains why it shares no budget with `challengeWaitMs`.
- A reader signal for `identity_check` and `agent_block`.
- Rule 7 (do not repeat a step that worked) is a Worker prompt rule.
- One tab only. Tabs arrive with the node 12 leftovers. A tab change during a countdown is not tested.

## Verification

- Model: transition tests for every new row, and fast-check properties over `arbScript` with `chore_read`, `clock` and `keep_control`:
  1. An automatic resume belongs to a resolve ask with a rule, after a witness, 3 s of done reads, `idle_ms >= 2500`, and no guard.
  2. No automatic resume for a kind with no rule.
  3. At most one read in flight. No read while a mode call runs.
  4. After `spent` or `kept`, no automatic resume for that key.
  5. The record exists if and only if a resolve ask with a rule is `taken_over`.
  6. A refused automatic resume leaves no notice.
  7. Properties (a) to (g) of node 22 stay green.
- Store: fake timers and a scripted `readChore`. Login returns by itself. The keyboard, away, payment and Keep control each block. `no_view` gives `spent`.
- Runtime: `__ky.chore` on the fixture pages (`login-otp.html`, `pincode-box.html`, `payment-frame.html`).
- Swift: logic-checks for `readChore` in user mode (no mode change, no ref change, payment hosts passed) and for the `quiet_ms` refusal (no `endEditing`). An XCTest for the presence time and the keyboard flag.
- Simulator: the browser lab shows the chore read on `blinkit.com` with the login dialog open and closed. The agent lab, with the lab Worker loading Blinkit, runs `handoff login`, Take over, close the dialog, the countdown, and an accepted `resolved`. Keep control and an up keyboard each block it.
