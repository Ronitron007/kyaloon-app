# Node 22 review verdict (lead judgment)

Date: 2026-10-16. Head under review: `9099b72` (spec reconciled at `d068619`). Reviewers: A (opus xhigh, safety and contract, 11 findings), B (opus xhigh, native and UI, 14 findings), C (opus xhigh, quality and tests, 23 findings plus 6 commit messages). The user allows only Opus, so the reviewers differ by angle, not by model.

Full findings: `reviewer-A.md`, `reviewer-B.md`, `reviewer-C.md` in this folder. IDs below are reviewer letter plus finding number.

## Intent

Node 22 builds the alpha human-in-the-loop UI. Every control request gets exactly one answer that the contract allows, or none after an abort. `resolved` only after a good resume. Never `approved` for `commit_method_selected`. Never `confirmation_seen`. No `start()` before a stored consent grant. One web view for the whole app.

## Act on

Each item names the fix. The fix owners follow these, test first.

### Safety and money paths

1. **A1 + C1 (consensus, critical).** A failed consent write still starts the task, and a test locks it in. Fix: `save_consent` reports `consent_saved { ok }`. `start` goes out only after `ok: true`. On failure the grant stays `absent` and the Start card shows a failure line. `consentStoreOf().save` throws when the key is null. Change the store test to expect no `task_start`. Fix spec effect rule 7 so it agrees with invariant 8.
2. **B1 (critical).** A tap on "Take over" or "I will pay" removes that button while the mode call runs, so the next button moves under the finger, and a second tap sends "Do not buy" or "End task". The closing sheet stays live. Fix: `choicesOf` keeps the starred choice, and the surface carries a `pending` flag, so the view disables the button and nothing moves. The closing card takes no touches.
3. **A2 (warning, common path).** The echo `user` event of the app's own `takeOver()` counts as a page touch. "I cannot do this", "End task" or "Do not buy" during a Take over call leaves the user in a full-screen free take-over while the agent goes on. Fix at the root, in two parts: (a) Swift `takeOver()` and `resume()` return the mode that they read inside the same `main.sync` block as the set, so the reply is the result of the command (A7); (b) `ModeCall.event` keeps only an event that goes against the call's target mode. A `user` event during a `take_over` call is the echo. An `agent` event during a `resume` call is the echo.
4. **A9 (follows from 3).** With an atomic reply, `resolved` needs the call's own reply of mode `agent`. An event no longer stands in for a failed reply. Change the test "answers resolved, also when the reply fails".
5. **A5.** A failed hand-back keeps `freeTakeOver: true` with mode `unknown`, so Take over stays off for the session and no Resume shows. Fix: every result other than mode `user` clears the user holders. Prefer one `control` value whose `user` member names its holder, so the illegal pair cannot exist.
6. **A4.** An abort or a client halt during payment hands the page back and hides it, so the user loses the merchant page in the middle of a payment. Fix: an abort of an ask that holds user mode keeps the user frame. The banner says the agent stopped and offers "Close", which then hands back. A halted or stopped client never starts a hand-back.
7. **A3.** A payment ask that arrives during a free take-over opens in `paying`, so the review card and its flags never show. Fix: a payment ask always opens in `asking`, and the review sheet shows over the take-over frame.
8. **A6.** A Cancel that loses the race to the grant drops `started`, and the card says "closed" while the agent shops. Fix: `started` in phase `cancelling` becomes `done started` with `open_run`, plus a line that the cancel came too late.
9. **C2 + A10.** The Start ignores the result of its own resume, and a Start during an in-flight mode call skips the resume. Fix: the Start waits for an in-flight call to end. `start` goes out only after a resume reply of mode `agent`, else the card shows `not_ready`.
10. **B2.** While the resume of a held ask runs, no control shows for up to 15 s. Fix: the banner keeps the owned ask during its own resume and shows its exits. Render the banner outside the layer.
11. **B3.** The keyboard of a take-over stays after the hand-back, and typed keys go into the hidden page. Fix: Swift `resume()` ends editing in the container before it sets mode `agent`. Add a device-check item.
12. **B12.** `box-none` on the take-over wrapper lets taps go through the status bar strip, the home strip and any banner gap to the screen below. Fix: `pointerEvents: 'auto'` when the frame has the banner.
13. **A11 + C10.** The store drops a wrong-tool answer and never settles it. A listener that throws drops the effects, or rejects inside the `answer` executor with no abort (sends `cancelled`). A rejected `start` or `cancelStart` freezes the card in `cancelling`. Fix: reject and log a wrong-tool answer. Run the effects before the listeners, and catch each listener error. Remove the abort listener in `settle`. Map a rejected Start call to `unavailable` and send the settle event.

### Native and view integrity

14. **B4 + B5.** In Watch the layer sits above the navigator, so a left-edge back swipe enters a take-over. The touch that enters user mode also reaches the page, which then moves down under the finger. VoiceOver can act on the page in Watch with no pause. Fix: in Watch the page takes no touches and is hidden from accessibility. A transparent `Pressable` over the clip, labeled "Take over", sends the free take-over (native `takeOver()`), with a left gutter free for the back swipe. The take-over frame sets `accessibilityViewIsModal`. This keeps the Notion pause trigger "a touch on the page" and removes the accidental page click.
15. **B6.** The view stays one native view in Watch only because of `overflow: 'hidden'`. Fix: `collapsable={false}` on the wrapper, from a pure `layerProps(frame)` with a node test.
16. **B7.** The device check runs a stand-in layer in the lab. Fix: the layer reads the user ID from the store, not from `useChatContext()`, so the lab mounts the real `AgentBrowserLayer`.
17. **B8 + C23.** Each streamed chat token renders the ask sheet again through the HeroUI portal, and `ChatScreen` re-renders the whole list on each agent step. Fix: `ChatAgentUi` depends only on the agent, the chat IDs and the active chat. Memoize the surface host. Add `useAgentUiSelector` with primitive results for `ChatScreen` and `StartCard`.
18. **B9.** Store disposal depends on `bind()` stopping the old agent first. Fix: the store disposes itself when the agent phase is `stopped`.
19. **B11.** An open `ProductSheet` covers the take-over page. Fix: close it when the presentation is not `hidden`.
20. **B13, B14.** "Open chat" calls `router.back()` with no back-stack check. The Start card ignores the decoded history result when the store is null or halted. Fix both.

### Structure the next engineer needs

21. **C3, C6, C7.** The hold rule lives in four places, the enable rules live twice, and two predicates for "something holds user mode" differ. Fix: one mapped `HOLD` table per family, one named predicate per action used by both the reducer and the selector, one holder predicate.
22. **C5.** `perform` compiles with a missing effect, `PAYMENT_FLAGS` is a hand list, and the test lists of statuses and phases miss members. Fix: exhaustive switch with a never check, derive the flag list, build the test lists from the contract enums.
23. **C11.** Dead branches for states the contract forbids (`HANDOFF_FAMILY.approval`, `familyOf`, the `exact` copy branch). Fix: narrow the types and delete them.
24. **C12, C13 (part).** The view repeats model rules with different results (the total limit, the agent target). Fix: `totalLimitOf` and `agentTargetOf` in the model, used by the card and the flags. Move `closedLine` and the copy maps out of the `.tsx` files.
25. **A8, C15.** "No request waits" does not assert the outcome, the fake native always fires the event before the reply, and the property generators use one chat with no Start or consent. Fix: assert each payload outcome equals the rule outcome, add an event-order switch to the fake native and run the mode tests in each order, extend the generators (two chats, Start, consent, every status and phase), and add consent and clamp properties.
26. **A7, C14.** The model file holds five concerns in 938 lines. Fix last, as a mechanical split: the reducer, the selectors, the frame.

## Consider

- **C4.** Type the choice path per family (`chooseIn<F>`), so D5 holds in types, not only in run-time checks and a property. Worth it if the split in item 26 makes it cheap.
- **C8.** Move store creation out of render into `bindChatAgent`. Item 18 covers the risk. The full move touches node 21 code.
- **C9.** Keep `{ chatId, toolUseId }` in the consent state and stop parsing the Start key.
- **C16.** Move `world.ts` to `touchPage`, delete `touch(n)`, read the Swift user-mode goldens. Touches node 21 tests.
- **B10.** The ui-guard style count no longer counts inline style objects that the new files pass by name.

## Noted

- C17 names (`unchanged`, the reducer `freeTakeOver`, `MODE_EFFECT`, the `debug` dependency), C18 the optional `event?`, C19 pinned counts and tautological asserts, C20 untyped templates, C21 dead exports, C22 no channel for a picked value (after the alpha).
- The six commit messages that do not match their diffs (C, commit list). The branch is local and the commits sit inside merges, so the parent records the corrections in the spec reconciliation and the PR body instead of a history rewrite.

## Dismissed

- None. Every finding names real code. Some are lower priority and sit under Consider or Noted.

## Agreement map

- A and C agree on the consent write (item 1) with the same trace. This is the highest signal.
- A and C agree that the mode mirror and the model file carry too much (A7, C14), and A, B and C each found a defect in the mode or hold logic (A2, A5, A9, A10, B1, B2, C3, C7). The pattern says the mode section patches a racy native reply. Item 3 fixes the root in Swift, so the JS rules get simpler, not longer.
- B alone covers the view tree, the keyboard, gestures and accessibility. Its findings rest on traces of the installed library code and on platform reading. The device check must confirm items 11, 14 and 15.
