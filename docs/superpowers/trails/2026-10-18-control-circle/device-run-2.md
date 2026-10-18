# Device run 2 (2026-10-18, iPhone 17e simulator, head 9b3077a)

Setup as in device run 1, with a Metro restarted with `--clear` (this Mac has no watchman) and a fresh lab Worker. Lab data reset before the task.

| Check | Result | Screenshot |
|---|---|---|
| D3. Back to chat from the panel, lab route "chat" | The page hides. The lab panel shows the return bar: the "Agent" mark, "The agent works in the store.", "Show the page". | sim/12 |
| Tap the return bar | The page opens in Watch again | sim/13 |
| `handoff login`, Take over, open the panel | The panel shows the body, a reserved hand-back line, Resume, I cannot do this, End task, Keep control. No label shows while the panel is open (D1). No "Last steps" block in a take-over (D2). | sim/14 |
| B1. Double tap Keep control | The first tap keeps control (`agent_ui.keep_control accepted`). The button stays in its place, turns off, and the kept line fills the reserved line. The second tap does nothing. The task stays `needs_user`, not cancelled. | sim/15 |
| Close the panel | The label shows "You keep control." and Resume, on the left of the circle (M5: the side with more room) | sim/16 |
| Resume in the label | `outcome: resolved`, status `running` | none |
| `pay`, I will pay on the sheet | `where: sheet`, mode user | none |
| Paying label | "Pay on the page.", the UPI fallback and I paid, on the left of the circle | sim/17 |
| Drag the circle to the lower left while paying | After the drop the label sits beside the circle with the full UPI line | sim/18 |
| I paid in the label | `outcome: user_says_ordered`, status `awaiting_confirmation`, all three results accepted | none |

Observation, not a defect of this change: in a take-over the page takes touches, so a tap on a Blinkit video banner opened the iOS full-screen video player. That player covers the app controls until the user closes it with its own close button. The web view could set inline media playback to keep videos inside the page. This belongs to the node 12 browser module.

Still not checked on a device: the iOS back swipe beside the circle on the real run route, VoiceOver, the largest Dynamic Type, a page keyboard under the circle, and the return bar on the real chat screen during a signed-in staging run.
