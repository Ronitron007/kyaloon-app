# Round 4 device check (run 8, iPhone 17e, code at `aeb900d` plus the model fix `c8ccf78`)

Two passes were void. In the first, the dev client used Metro 8081, the node-21 demo server of the owner, so the app ran that bundle. In the second, the app ran the native build of PR #29. Its mode replies carry `gen`, and the main-branch JS rejects that reply, so each Start ended with "The phone is not connected". The third pass ran a fresh `expo run:ios` build of this branch on Metro 8082. Evidence: `../sim/worker-run8.log`, `../sim/worker-run8b.log`, `../sim/run8-trace.txt`, the screenshots 20 to 22.

| Check | Result | Evidence |
|---|---|---|
| A 1 s hold on the Watch area starts the free take-over (E4-N6) | VERIFIED | `20-watch-hold-takeover.png`. A 100 ms touch does the same. |
| A touch on the free banner logs `agent_ui.banner_touch` with `key: "free"` and `live: true` (E4-N3) | VERIFIED | `run8-trace.txt` |
| "Resume agent" logs `agent_ui.press` with `choice: "free_resume"` (E4-N3) | VERIFIED | `run8-trace.txt` |
| `pay flagged`: the total and both flags sit in the pinned block above the buttons, below the scroll body (E4-W1) | VERIFIED | `21-pay-flagged-pinned.png` |
| "I will pay", then "I paid": `user_says_ordered`, accepted, task `awaiting_confirmation` | VERIFIED | `worker-run8.log` |
| `pay tall`: the total and all four flags stay pinned while the ten lines scroll (E4-W1) | VERIFIED | `22-pay-tall-pinned.png` |
| "Do not buy" on the tall card: `abandoned`, accepted | VERIFIED | `worker-run8b.log` |
| The scroll indicator flash on mount (E4-W1) | NOT OBSERVABLE on a screenshot | |
| VoiceOver reaches the card (E4-W2) | NOT RUN. Needs a VoiceOver pass by the owner | |
| The composer keyboard closes when an ask opens (E4-N1) | NOT RUN. The lab has no composer | |
| A card that opens within 1000 ms of a close is inert (E4-N4) | NOT OBSERVABLE by hand. The pure rule has tests | |
| The iPhone SE | NOT RUN. The device type does not run on iOS 27 | |

Lessons for the next run. Check which Metro the dev client uses: `lsof -nP -iTCP:8081 -sTCP:LISTEN` shows the owner's demo server. Check which native build the simulator carries: a `gen` field in the lab's `agent_ui.mode_reply` line means the PR #29 build. Reset lab data after each Worker restart. Otherwise the new task's tool id collides with the old ledger row, and the Start card stays closed.
