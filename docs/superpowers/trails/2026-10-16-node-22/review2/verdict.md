# Node 22 review round 2: lead verdict

Date: 2026-10-16. Range: `9099b72..a3efaf2` (the F1, F2 and F3 fix commits). Reviewers: A2 (opus xhigh, safety and contract, 6 findings, 11 scratch tests), B2 (opus xhigh, views and the signed-in path, 6 findings plus a defect analysis). Both reviewers mark most round-1 items FIXED. Item 14 is PARTLY fixed (finding B2-1), item 26 is PARTLY done, and item 23 is PARTLY done.

## Act on

1. **A2-1 (warning).** A waiting Start opens a resume while the user holds the page, so a login take-over loses the page and its ask gets no answer. Fix: `startsSent` keeps a Start waiting while `holdsUser` is true. It opens a Start resume only for control `unknown`. The hand-back that ends a hold then lets the Start go out. Add the property "no resume owned by a Start opens while `holdsUser` is true".
2. **A2-2 and A2-3 (warning and nit).** A free hold loses the page on a client halt or a final task, and an aborted "I will pay" call leaves a hidden page in user mode with no Close. Fix: key the stopped hold on user mode, not on the aborted ask. When the agent leaves `running`, or the chat of a free hold stops being live, a free hold becomes `{ kind: 'stopped', chatId }`. A `user` reply for a removed ask while the agent does not run also makes a stopped hold. One rule: the page stays with the user until Close.
3. **B2-1 (warning).** On iOS 26 and later the full-screen back swipe starts anywhere, and the Watch `Pressable` in the layer swallows it and starts a take-over. Fix: delete the pad, `watchPadOf` and the gutter from the layer. The run screen spacer, inside the stack screen, becomes the `Pressable` for the free take-over. The lab gets the same target under its top panel. The device check confirms the swipe.
4. **B2-2 (warning).** During the hand-back of a held ask, the banner still says "You are in control" and the payment lines, while no page shows. Fix: the ask `Banner` carries `handingBack`, and `bannerTextOf` shows one fixed line ("The page goes back to the agent.") with the exits. Test the text.
5. **B2-5 (nit, money path).** When an answer leaves another ask open, the sheet swaps the card in place, so a second tap on the same slot answers the next ask. Fix: key the card by the ask key, and keep a new card inert for 300 ms after it replaces another card in an open sheet.
6. **A2-4 (nit).** A login ask that opens during a free Take over call stays in `asking`. Fix: the free take-over reply uses the same holder rule as row A2 (`takenOver`).
7. **A2-5 (nit, test truth).** The `after_reply` fake lets an echo cross the reply of a later call, and the A2 store test asserts only the end state. Fix: the fake flushes pending echoes when the next mode call starts. The A2 test asserts the control trace. Add a fake switch for a touch event after the reply of a running call, and cover it.
8. **A2-6 and B2-3 (nit, structure).** Delete `choicesOf`'s unused `_state`, `LayerInput.resuming`, `LayerInput` and `layerOf` (pass the `Presentation`), and give `LayerFrame` one `full` flag. Delete the unreachable test. Move `canChoose` next to the other action predicates. Export from the barrel only the names other files import.
9. **B2-6 and item 23 rest (nit).** Narrow the handoff ask input so kind `approval` always carries `approval`. Delete `HANDOFF_COPY.approval` and the two fallbacks.
10. **B2-4 (nit).** Wrap the lab `openLabChat` in `useCallback`.
11. **The open first-tap defect.** Neither reviewer can explain it from the code. Add Debug-only instrumentation: log `onPressIn` and `onPress` of each ask button with a time, the result of `choose` in the store (accepted or unchanged), and the gorhom `onAnimate` and `onChange`. The parent then reproduces on the device.

## Consider

- A2-6: one holder value `hold: { kind: 'ask'; key } | { kind: 'free' } | { kind: 'stopped'; chatId } | null`, so a held ask and a free hold cannot both exist. Do it only if item 2 makes it the natural shape.
- Item 26: split the 1680-line model test into files by section with one shared harness.

## Noted

- B2 checked the signed-in path by code: the root layout, the HeroUI portal, the run route and deep link, the Start card in the chat, the composer lock, sign-out and account switch. No finding. A device run of that path still needs the owner's sign-in on the direct transport.
