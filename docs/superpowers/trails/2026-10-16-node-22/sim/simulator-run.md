# Node 22 device check (plan P2)

Date: 2026-10-16, 19:12 to 19:26 local time. Device: iOS simulator "iPhone 17e", iOS 27.0. App: the Debug dev build of `abhay/node-22-hitl-ui` at `118f742`, with the Swift `takeOver()` and the atomic mode replies. Worker: the scripted lab Worker (`LAB_PORT=8788 npm run lab:worker`). Lab: `kyaloon://agent-lab?ui=node22&port=8788`, signed out, with the node 22 store, the real `AgentBrowserLayer`, the real ask sheet, the real Start card and the real consent overlay.

The run used port 8788 and a second simulator, because a demo of node 21 held port 8787, port 8081 and the iPhone 17.

## Results

| P2 step | Check | Result | Evidence |
|---|---|---|---|
| 4 | The Start opens the consent overlay with the node 08 text and equal "Not now" and "I agree" buttons | VERIFIED | `01-consent.png` |
| 4 | The Debug build shows the owner marker for `PROVIDER_RETENTION` | VERIFIED | `01b-consent-owner-marker.png` |
| 4 | "I agree" stores the grant, then one `task_start` goes out with `max_total_inr` 5000, and the Worker accepts `started` | VERIFIED | `worker-run1.log` |
| 4 | A later Start with a stored grant shows no notice | VERIFIED | `worker-run2.log` |
| 5 | A visible step: both actions `ok`, accepted | VERIFIED | `worker-run1.log` |
| 5 | The step feed shows a tick | INCONCLUSIVE | The lab has no run screen. The feed rule has unit tests. |
| 6 | The real layer in the hidden frame (opacity 0, route blurred): two steps `ok` and accepted, and the page scrolls | VERIFIED | `03-hidden-real-layer.png`, `worker-run2.log` |
| 7 | A tap on the Watch clip starts a free take-over with "You are in control. The agent waits." and "Resume agent" | VERIFIED | `04-watch-touch-takeover.png` |
| 7 | A step during the take-over: every action `refused_user_control`, and the page is `withheld: user_control` | VERIFIED | `worker-run1.log` |
| 7 | "Resume agent" returns to Watch, and the next step is `ok` | VERIFIED | `worker-run1.log` |
| 8 | `handoff login`: the sheet uses fixed copy, the model reason is secondary text, and the buttons are Take over, "I cannot do this" and End task | VERIFIED | `05-login.png` |
| 8 | Take over, then Resume: `resolved` with the observed page (no `withheld`), accepted | VERIFIED | `05b-login-takeover.png`, `worker-run1.log` |
| 10 | `otp` resolved, `captcha` declined, `address` approved, `outside_host` approved with `host_approved` `secure.payu.in` | VERIFIED | `06-*.png`, `worker-run1.log` |
| 10 | `location`, `identity_check`, `cart_cta`, `stuck` | NOT RUN | The same resolve sheet as `login`, `otp` and `captcha`. The answers have unit tests. |
| 11 | `approval commit_method_selected`: no Approve button. Take over, then Resume answers `declined`, accepted | VERIFIED | `07-commit_method_selected.png`, `worker-run1.log` |
| 11 | The other five approval kinds | NOT RUN | The same approve card as `address`. The answers have unit tests. |
| 12 | `listing exact` answers `auto_accepted` with no sheet. `different_pack` shows both sides, and "Find another listing" answers `user_rejected` | VERIFIED | `08-different_pack.png`, `worker-run1.log` |
| 13 | `pay flagged`: the review card shows ₹ amounts, a bold total and the two flags that apply at a ₹5,000 limit | VERIFIED | `09-review.png` |
| 13 | "I will pay" shows the paying banner with the UPI fallback text, "I paid", "I did not pay" and "Give control back" | VERIFIED | `10-paying.png` |
| 13 | "Give control back" returns to the review card with no answer | VERIFIED | `worker-run1.log` (no result until "I paid") |
| 13 | "I paid" answers `user_says_ordered`, accepted, and the task moves to `awaiting_confirmation`. The page view is hidden after the hand-back | VERIFIED | `10b-after-paid.png`, `worker-run1.log` |
| 14 | A kill during payment, then a relaunch: the Worker sends the call again with `pending: true`, and the card says "The app restarted during payment. Did you pay?" with "I paid" first | VERIFIED | `11-recovered.png`, `worker-run2.log` |
| 14 | "I paid" on the recovered card answers `user_says_ordered`, accepted | VERIFIED, on the second tap | `worker-run2.log` |
| 15 | `handoff login` while the page is hidden shows the sheet. "End task" answers `cancelled`, accepted, and the task ends `abandoned` | VERIFIED | `worker-run2.log` |

## Defect found

The first tap on a freshly shown ask sheet sometimes does nothing. It happened on the recovered payment card right after the relaunch, with no native call in between: the Worker got the result only after a second tap. No wrong answer went out. The cause is not traced. It is open as a follow-up.

## Not covered

A real merchant page and a real model. The run used `example.com` and scripted calls. Node 28 owns the staging runs. These device-check items stay INCONCLUSIVE until then: the Watch clip and the highlight box, a hidden page that focuses an input, and the keyboard close on Resume with a real page field.
