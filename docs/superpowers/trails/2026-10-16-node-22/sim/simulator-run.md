# Node 22 device check (plan P2)

Date: 2026-10-16, 19:12 to 19:26 local time. Device: iOS simulator "iPhone 17e", iOS 27.0. App: the Debug dev build of `abhay/node-22-hitl-ui` at `118f742`, with the Swift `takeOver()` and the atomic mode replies. Worker: the scripted lab Worker (`LAB_PORT=8788 npm run lab:worker`). Lab: `kyaloon://agent-lab?ui=node22&port=8788`, signed out, with the node 22 store, the real `AgentBrowserLayer`, the real ask sheet, the real Start card and the real consent overlay.

The run used port 8788 and a second simulator, because a demo of node 21 held port 8787, port 8081 and the iPhone 17. Correction: before the run found that demo, the baseline build at 08:10 reinstalled and relaunched the app on that iPhone 17, and owner K ran the Swift tests on it. Check the node 21 demo before you rely on it.

Three Worker runs: `worker-run1.log` (steps 4 to 13), `worker-run2.log` (steps 6, 14, 15 and a second Start) and `worker-run3.log` (the kinds that run 1 did not cover). The lab ledger and the Worker were reset between runs.

## Results

| P2 step | Check | Result | Evidence |
|---|---|---|---|
| 4 | The Start opens the consent overlay with the node 08 text and equal "Not now" and "I agree" buttons | VERIFIED | `01-consent.png` |
| 4 | The Debug build shows the owner marker for `PROVIDER_RETENTION` | VERIFIED | `01b-consent-owner-marker.png` |
| 4 | "I agree" stores the grant, then one `task_start` goes out with `max_total_inr` 5000, and the Worker accepts `started` | VERIFIED | `worker-run1.log` |
| 4 | A later Start with a stored grant shows no notice | VERIFIED (observed) | `worker-run2.log` and `worker-run3.log` show `task_start` right after the tap. No screenshot of the absent notice is saved. |
| 5 | A visible step: both actions `ok`, accepted | VERIFIED | `worker-run1.log` |
| 5 | The step feed shows a tick | INCONCLUSIVE | The lab has no run screen. The feed rule has unit tests. |
| 6 | The real layer in the hidden frame (opacity 0, route blurred): two steps accepted. `get_page_info` is `ok` twice. The first `scroll` is `ok`, and the second is `no_effect` because the page was at its end. | VERIFIED | `03-hidden-real-layer.png`, `worker-run2.log` |
| 7 | A tap on the Watch clip starts a free take-over with "You are in control. The agent waits." and "Resume agent" | VERIFIED | `04-watch-touch-takeover.png` |
| 7 | A step during the take-over: every action `refused_user_control`, and the page is `withheld: user_control` | VERIFIED | `worker-run1.log` |
| 7 | "Resume agent" returns to Watch, and the next step is `ok` | VERIFIED | `worker-run1.log` |
| 8 | `handoff login`: the sheet uses fixed copy, the model reason is secondary text, and the buttons are Take over, "I cannot do this" and End task | VERIFIED | `05-login.png` |
| 8 | Take over, then Resume: `resolved` with the observed page (no `withheld`), accepted | VERIFIED | `05b-login-takeover.png`, `worker-run1.log` |
| 10 | `otp` resolved, `captcha` declined, `address` approved, `outside_host` approved with `host_approved` `secure.payu.in` | VERIFIED | `06-*.png`, `worker-run1.log` |
| 10 | `location`, `identity_check`, `cart_cta`, `stuck`: each sheet shows its own copy, and "I cannot do this" answers `declined`, accepted | VERIFIED | `12-handoff-*.png`, `worker-run3.log` |
| 9 | Touch the page while the login sheet is open | SUPERSEDED | The sheet covers the page, and the page takes no touches outside a take-over (review item 14). The sheet's Take over button is the path, and step 8 verifies it. A tap on the visible page above the sheet changed nothing. |
| 11 | `approval commit_method_selected`: no Approve button. Take over, then Resume answers `declined`, accepted | VERIFIED | `07-commit_method_selected.png`, `worker-run1.log` |
| 11 | `unit_price_over_cap`, `total_over_cap`, `unexpected_cart_line`, `substitute`, `coupon_side_effect`: each card shows its own copy and the limits it knows, and Decline answers `declined`, accepted | VERIFIED | `12-approval-*.png`, `worker-run3.log` |
| 12 | `listing exact` answers `auto_accepted` with no sheet. `different_pack` shows both sides, and "Find another listing" answers `user_rejected` | VERIFIED | `08-different_pack.png`, `worker-run1.log` |
| 12 | `different_product` and `unsure` answer `user_rejected`, accepted | VERIFIED | `12-listing-*.png`, `worker-run3.log` |
| 13 | `pay flagged`: the review card shows ₹ amounts, a bold total and the two flags that apply at a ₹5,000 limit | VERIFIED | `09-review.png` |
| 13 | "I will pay" shows the paying banner with the UPI fallback text, "I paid", "I did not pay" and "Give control back" | VERIFIED | `10-paying.png` |
| 13 | "Give control back" returns to the review card with no answer | VERIFIED | `worker-run1.log` (no result until "I paid") |
| 13 | "I paid" answers `user_says_ordered`, accepted, and the task moves to `awaiting_confirmation`. The page view is hidden after the hand-back | VERIFIED | `10b-after-paid.png`, `worker-run1.log` |
| 14 | A kill during payment, then a relaunch: the Worker sends the call again with `pending: true`, and the card says "The app restarted during payment. Did you pay?" with "I paid" first | VERIFIED | `11-recovered.png`, `worker-run2.log` |
| 14 | "I paid" on the recovered card answers `user_says_ordered`, accepted | VERIFIED, on the second tap | `worker-run2.log` |
| 15 | `handoff login` while the page is hidden shows the sheet. "End task" answers `cancelled`, accepted, and the task ends `abandoned` | VERIFIED | `worker-run2.log` |

## Run 4 and run 5 (after the round-2 fixes, build at `f0aaf15`)

| Check | Result | Evidence |
|---|---|---|
| A tap in the Watch area reaches the new lab target (the layer has no pad) and starts a free take-over with "You are in control. The agent waits." | VERIFIED | `worker-run4.log`, this session |
| "Resume agent" returns the page, and the next step is `ok` | VERIFIED | `worker-run4.log` |
| The Debug trace logs the sheet animation, the press and the store choice | VERIFIED | `first-tap-trace.txt` |
| A recovered payment card after a kill: one tap on "I paid" 10 s after the sheet settles answers `user_says_ordered`, accepted | VERIFIED | `first-tap-trace.txt`, `worker-run4.log` |
| The same, with one tap 550 ms after the sheet starts to open (before it settles) | VERIFIED | `first-tap-trace.txt`, `worker-run5.log` |
| The back swipe on the run route on iOS 26 and later | INCONCLUSIVE | It needs the signed-in path. The lab has no back stack. |

## Run 6 (the final build, code at `f0aaf15`, head `5b740a0`)

One pass through the money path on the PR head, after the docs commits. The Worker and the lab data were reset first. Every answer the phone sent was accepted. Evidence: `worker-run6.log` and the Debug trace `run6-trace.txt`.

| Check | Result | Evidence |
|---|---|---|
| Start with the cap at 5000, no auto address and no auto coupon: `task_start` carries these settings, and the Worker grants it. The result reports `started` with the page | VERIFIED | `worker-run6.log` |
| `browser_step` runs with the page hidden, and the result comes back in 400 ms | VERIFIED | `worker-run6.log` |
| `handoff login`: Take over, then Resume. The answer is `resolved` with the observed page, after 17 s of user time | VERIFIED | `worker-run6.log`, `run6-trace.txt` |
| `approval commit_method_selected`: the card has no Approve. Take over, then Resume. The answer is `declined`, as N22-D5 says | VERIFIED | `worker-run6.log`, `run6-trace.txt` |
| `pay flagged`: the review card shows the lines, the fees and the flags. "I will pay", then "Give control back", returns to the card with no answer | VERIFIED | `worker-run6.log` (no result between the two presses) |
| "I will pay" again, then "I paid": the answer is `user_says_ordered`, accepted, and the task moves to `awaiting_confirmation` | VERIFIED | `worker-run6.log`, `run6-trace.txt` |
| Every press on a fresh sheet answered on the first tap (8 presses, 8 choices in the trace) | VERIFIED | `run6-trace.txt` |
| After a Worker restart, the client gets `invalid_cursor` and reconnects with a fresh cursor (node 21 behaviour) | VERIFIED | `worker-run6.log`, last lines |

## Run 7 (the round-3 fixes, code at `372717d`)

One pass through the round-3 view fixes on the iPhone 17e, with the lab Worker on the new `tall` commands. The iPhone SE device type does not run on iOS 27, so the SE check stays open. Evidence: `worker-run7.log`, `run7-trace.txt` and the screenshots 14 to 19.

| Check | Result | Evidence |
|---|---|---|
| `listing tall` (300 characters of evidence, a 200-character title): the card reaches the top inset, and all three buttons stay on the screen | VERIFIED | `14-listing-tall.png` |
| "Use this listing" answers `user_accepted`, accepted | VERIFIED | `worker-run7.log` |
| A vertical drag on the Watch area starts no take-over. The page stays in Watch | VERIFIED | this session, the screenshot after the drag equals the Watch state |
| A tap on the Watch area starts the free take-over with "You are in control. The agent waits." and "Resume agent" | VERIFIED | `15-watch-tap-takeover.png` |
| `handoff login` during the free hold swaps the banner to the login ask with Resume, "I cannot do this" and "End task" | VERIFIED | `16-banner-swap-login.png` |
| The 300 ms inert window of the swap | NOT OBSERVABLE on a screenshot. The pure rule has tests at 299 ms and 300 ms | `agent-ui-view.test.ts` |
| Resume answers `resolved` with the observed page, accepted | VERIFIED | `worker-run7.log` |
| `pay tall` (10 lines at the contract maximum, four flags): the body scrolls, and "I will pay" and "Do not buy" stay in a fixed footer | VERIFIED | `17-pay-tall-top.png`, `18-pay-tall-scrolled.png` |
| "I will pay" shows the paying banner with the UPI fallback text | VERIFIED | `19-paying-run7.png` |
| "I paid" answers `user_says_ordered`, accepted, and the task moves to `awaiting_confirmation` | VERIFIED | `worker-run7.log` |
| The Debug trace logs `agent_ui.sheet_state` on each sheet change and `agent_ui.sheet_touch` with `live: true` on the tap | VERIFIED | `run7-trace.txt` |
| The iOS 26 back swipe on the run route | INCONCLUSIVE | Needs the signed-in path, as before |

## Not run

- The signed-in app path: the chat screen with the Start card, `ChatBrowserLayer` at the root, `app/task/[id]`, the step feed and the composer lock. The dev build uses the proxy transport (`EXPO_PUBLIC_CHAT_API_URL` is empty), where the agent is always null. A run needs a sign-in by the owner on the direct transport and a Worker with the app's contract hash. INCONCLUSIVE.
- Device-check item 3 (the banner over a sticky page header) and review items 14 and 15 (the back-swipe gutter, VoiceOver, one native view in Watch). The lab page has no sticky header, and the lab does not show the run screen. INCONCLUSIVE.

## Defect found

The first tap on a freshly shown ask sheet sometimes does nothing. It happened on the recovered payment card right after the relaunch: the Worker got the result only after a second tap. No wrong answer went out. In run 3, 16 first taps on fresh sheets all answered. After the round-2 fixes, a Debug trace logs each press and each choice. With the trace, two relaunch attempts (one tap after the sheet settled, one tap during its open animation) both answered on the first tap. The defect does not reproduce on the current build. It stays open with the trace in place, so the next sighting shows which step drops the tap.

## Not covered

A real merchant page and a real model. The run used `example.com` and scripted calls. Node 28 owns the staging runs. These device-check items stay INCONCLUSIVE until then: the Watch clip and the highlight box, a hidden page that focuses an input, and the keyboard close on Resume with a real page field.

## Run 9 (the mode generation counter, N22-R78, Swift at `3a94936`, JS at `c59a2ce`)

PR #29 called this run "run 8". The rebase onto PR #27 renamed it to run 9, because PR #27 records its own run 8 (round 4) in `../review4/device-check.md`. The commit IDs in this section are the commits before the rebase.

Date: 2026-10-17, 07:35 to 07:38 local time. Device: the iPhone 17e simulator, iOS 27.0, a fresh Debug build with Metro on port 8083 and the lab Worker on port 8789 (the old Worker of run 7 still held port 8788). Lab: `kyaloon://agent-lab?ui=node22&port=8789`, signed out. The lab data was reset before the run. Evidence: `worker-run9.log`, `run9-trace.txt` (the Debug mode traces from Metro) and the screenshots 23 to 25.

| Check | Result | Evidence |
|---|---|---|
| The mount read replies mode `agent` with generation 0 | VERIFIED | `run9-trace.txt` line 2 |
| Start with the stored grant: `task_start` goes out, the Worker grants it, one step runs `ok` twice | VERIFIED | `worker-run9.log` |
| A tap on the Watch area starts the free take-over. The reply is mode `user` with generation 1. The echo event with generation 1 arrives after the reply, and the model drops it as stale (`accepted: false`) | VERIFIED | `23-watch-tap-takeover-run9.png`, `run9-trace.txt` lines 3 and 4 |
| `handoff login` during the free hold swaps the banner to the login ask with Resume, "I cannot do this" and "End task" | VERIFIED | `24-login-banner-run9.png` |
| Resume: the reply is mode `agent` with generation 2, the echo with generation 2 is dropped as stale, the answer is `resolved`, and the Worker accepts it | VERIFIED | `25-after-resume-run9.png`, `run9-trace.txt` lines 5 and 6, `worker-run9.log` |
| A JS reload after the run (a new store with `modeGen` 0) reads the native counter at generation 2 | VERIFIED | `run9-trace.txt` line 7 |

The run did not touch the iPhone 17, port 8081, port 8787 or port 8788.
