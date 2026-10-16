# Node 22 arena: synthesis

Date: 2026-10-16. Inputs: `brief.md`, `candidate-1.md`, `candidate-2.md`, `candidate-3.md`, `judge.md` (opus xhigh).

## Base

Candidate 1, "one pure model". Judge score 27, against 21 (candidate 2) and 17 (candidate 3). The parent agrees on the base.

Reasons, checked by the parent:

1. One pure transition function holds every safety rule. The family tables use `satisfies` over the contract enums, so a new `HandoffKind` or `ApprovalKind` fails the build until it gets a family.
2. One `modeCall` field owns "a native mode call is in flight". No second writer decides the mode.
3. The view never unmounts and never moves in the view tree. Only its style changes.
4. `ChatProvider.tsx` does not change. No new route except `app/task/[id].tsx`.
5. The parent checked defect C1-2 in the code. `askControl` awaits `port.answer` (`src/agent/client/agentClient.ts:494`). A port that never settles after an abort keeps the `asks` entry and blocks the serial queue of that call key. The fix is required, not optional.

## Grafts

From candidate 2:

- G1. The port rejects the waiter on abort. The client then returns `ABORTED` and sends nothing (fixes C1-2).
- G2. `mode: 'unknown'` counts as `agent` for the free Take over guard. The store reads the mode again when the view mounts (fixes C1-1).
- G3. D7 as a type: the answer rule of `resolved` carries `before: 'resume_required'`. The `resolve` rows of the reducer come from one typed answer table.
- G4. When the mode is `user` at a Start, the store calls `resume()` before `start()`.
- G5. A "Give control back" choice in the payment take-over. It returns to the review card with no answer.

From candidate 3:

- G6. The `noticeReady` gate. A Release build cannot open the notice or start while an owner value is missing. A Debug build shows a visible marker in place of the value. The tests stay green.
- G7. A recovered `stop_at_payment` shows "I paid" and "I did not pay" first.
- G8. `frameOf` turns page touches off while `modeCall` is a `resume`.
- G9. The Start result decode in `history-decode.ts`, so a reloaded Start card shows started or cancelled.
- G10. The "Another chat needs you" line with Open, on the ask sheet, when the ask chat is not the active chat.

## Rejects

- Routes as the state and swipe-to-hide (candidate 2). A dedupe rule in an effect dropped a real ask (C2-1), and a hidden ask can expire.
- The split Watch on the chat screen and control activities as chat messages (candidate 3). The alpha puts Watch on the run route, and the chat reducer stays free of buying logic.
- Deletion of the node 21 lab driver (candidate 3). Keep `labUiPort` behind the lab switch.
- The boot `read_mode` before a view exists (candidate 1, C1-1).

## Parent corrections to the judge

- The judge rejects `support@kyaloon.com` as an invented value. It is in the node 08 notice text, section 4.1 (`.audit/node-08-consent-excerpt.md`). Keep it. The privacy policy URL is not in any source (node 08 Q17). It joins `PROVIDER_RETENTION` as an owner value behind the G6 gate.
- Shared risk 3 of the judge (two live tasks in two chats on one view) cannot occur: the Worker holds one running task per user with the UserDO lock (node 14). The design states this as an assumption with its source.

## Open, for the device check

- Shared risk 2: WebKit under an opacity 0 parent above the navigator. All three candidates hide the view this way. The spike (`.audit/spike-opacity.patch`) waits for the simulator access grant. The design keeps the hidden placement in one named constant, so the fallback (the view in the window but off the visible area, opacity 1) is a one-line change if the device check fails.
- The judge's residual: the Watch clip of a full-height page hides the highlight box of an action below the clip line. Check on the device.
