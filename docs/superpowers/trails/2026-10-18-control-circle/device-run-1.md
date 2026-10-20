# Device run 1 (2026-10-18, iPhone 17e simulator, head e0f8353)

Setup:

- Debug app with the #31 native build. No native diff on this branch.
- The lab bundle came from a Metro on port 8085, started with `EXPO_PUBLIC_CHAT_API_URL=` (empty). The lab refuses to run while a signed-in staging agent exists.
- Lab Worker `LAB_PORT=8790 npm run lab:worker`, fed by `tail -n0 -f` of a command file.
- The lab opened at `kyaloon://agent-lab?ui=node22&port=8790`, task `https://blinkit.com/`.

| Step | Result | Screenshot |
|---|---|---|
| Chat of the ended run 5, on the staging bundle | No return bar, which is correct for a final task | none |
| Start, Watch | The page fills the screen. The "Agent" circle sits at the right edge. | sim/01 |
| Tap the circle | The panel opens below the circle: status, now line, Take over, Back to chat | sim/02 |
| Two lab steps with the panel open | "Last steps" shows both lines. The panel stays open. | sim/03 |
| Tap the page with the panel open | The panel closes. No mode reply, so no take-over. | none |
| Drag the circle to the lower left | It snaps to the left edge | sim/04 |
| `handoff login` | The ask sheet shows as before. Take over works. | sim/05 |
| Take-over | The page keeps its full size. The circle shows "You". The label shows "Log in to the store" and Resume. | sim/06 |
| Tap the circle | The panel opens above the circle: the body, Resume, I cannot do this, End task, Keep control | sim/07 |
| Resume in the label | The lab Worker gets `outcome: resolved`. The mode goes back to agent. The circle shows "Agent". | sim/08 |
| `pay`, then I will pay on the sheet | The review sheet shows as before. "I will pay" comes from the sheet only (`where: sheet`). | sim/09 |
| Paying | The label shows "Pay on the page.", the UPI fallback line and "I paid" | sim/10 |
| Tap the circle | The panel shows I paid, I did not pay, Give control back, `TAP_PAY` and the UPI fallback | sim/11 |
| I paid in the label | `outcome: user_says_ordered`, status `awaiting_confirmation`. All five ledger rows are accepted. | none |

Defects found:

1. D1. While the panel is open, the label stays visible below it and repeats the primary button ("Resume", "I paid"). That adds clutter, which the owner asked to remove.
2. D2. In a take-over panel, the "Last steps" heading shows with no visible step line. The scroll body is too short for the steps under four buttons. In a take-over the agent does not act, so the steps add nothing there.
3. D3. The return bar on the chat screen is not visible in the lab, because the lab has no chat screen. Unit tests cover it. A lab view of the bar is needed for a device check.

Not checked in this run: the iOS back swipe beside the circle on the real run route, VoiceOver, the largest Dynamic Type, and a page keyboard under the circle.
