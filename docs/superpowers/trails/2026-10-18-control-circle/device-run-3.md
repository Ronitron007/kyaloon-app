# Device run 3 (2026-10-18, iPhone 17e simulator, head 323e2c7)

Setup as in device run 2: a Metro restarted with `--clear`, a fresh lab Worker, lab data reset before each task.

| Check | Result | Screenshot |
|---|---|---|
| `pay`, I will pay on the sheet, tap the circle | The paying panel opens at once: "Ready to pay.", the body, then the UPI fallback pinned above I paid, I did not pay and Give control back. The label hides. | sim/19 |
| Tap the circle again, then again | The panel closes, then opens. Each change shows within one frame (temporary logs: `dock_toggled` at +0 ms, the panel render at +5 ms). | none |
| I paid in the panel | `outcome: user_says_ordered`, status `awaiting_confirmation` | none |

Two earlier tries in this run did not open the panel on the first circle tap after the payment take-over:

- In the first try, my test sent `pay` twice, so two payment asks were open. That is a test fault, not an app state the Worker can produce.
- In the second try, the screenshot showed the label 1 s after the tap. A touch on the panel 80 s later shows that the panel was open by then.
- The clean repeat with the temporary logs opened the panel at once. I removed the logs afterwards.

The cause of the second miss is not known. On a real phone, check the first circle tap after "I will pay".
