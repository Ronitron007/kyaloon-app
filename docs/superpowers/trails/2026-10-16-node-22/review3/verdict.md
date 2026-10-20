# Node 22 review round 3: lead verdict

Date: 2026-10-16. Code head: `5b740a0` (code at `f0aaf15`). Range with no earlier review: `f7f84b7..f0aaf15` (fix G and `ae938cb`). Reviewers, all Opus xhigh: A3 (safety and the contract, 4 nits, 2 scratch files, the 9 round-2 scratch tests), B3 (views, layer, lab and the signed-in path, 1 warning and 5 nits, 2 probes), C3 (tests, CI and quality, 6 warnings and 12 nits, 21 mutations and a coverage probe). Every reviewer marks the 11 round-2 act-on items FIXED or PARTLY. PARTLY: item 1 (tests cover a held ask only), item 3 (the device swipe check and the drag), item 5 (the 300 ms timer has no test).

Already done before the reports: C3-1 and C3-2 (`dfcb7f3`: the 30 s cap on the comment-lint tests and the `app-tests` workflow).

## Act on

### Model and store (owner: fix3-model)

1. **A3-2 and C3-16 (warning).** Two holders can exist at once, and an answer ends a stopped hold with no Close. Decision: an answer ends a free hold and the hold of the answered ask. A stopped hold ends only on Close. No ask takes the free hold while a mode call is open. No choice that needs a mode call runs for an ask while another ask is held. Add the property "at most one holder" (A3 P1) and the R53 property for a stopped hold.
2. **A3-1 (nit).** The late `user` reply uses `agent !== 'running'` only. Use the `pageKept` test (agent running and the chat watched) for the chat of the owner.
3. **A3-3 (nit).** Two waiting Starts go out in one serial batch, and a Cancel in that window does not stop the queued `start()`. The store checks the phase of the key right before it calls `start()`, and a `start` effect does not block the batch.
4. **C3-5 (warning).** The cap property misses a revert of `ae938cb` in 20 of 20 runs. Add a dedicated property: a random Start, a cap-lowering snapshot at a random point before the reply, then the reply.
5. **C3-6 (warning).** No test covers a Start that waits during a free or a stopped hold. Add both.
6. **C3-3 (nit).** Give the C6 property a 30 s timeout.
7. **C3-11 (nit).** The waiting Start phases store a request that nothing sends. Type `wait: 'consent' | 'mode'` with `chatId` and `toolUseId` only, and `wait: 'worker'` with the request.
8. **C3-12, C3-10, C3-13, C3-14 (nit).** Write `=== 'unknown'` in `startsSent`. Drop `export` from the five dead names. Give `BANNER_COPY` an `as const satisfies` type. Rename `openAskOf` to `askOrAnswerOf`.

### Views, layer and lab (owner: fix3-views)

9. **B3-1 (warning).** A tall ask card pushes its buttons below the screen, and the sheet cannot scroll or close. Put the card body in `BottomSheetScrollView`, keep the choice buttons in a fixed footer, and cap the sheet height below the top inset. Add lab seeds at the contract maximum (10 payment lines, a listing with 300 characters of evidence).
10. **C3-4 (warning).** The 300 ms inert rule has no test with a clock. Put the settle time in the pure sheet state (`settleAt`), and let the component only schedule a render. Test 299 ms and 300 ms with a fixed `now`.
11. **B3-2 (nit).** The banner swaps "Resume agent" into the "Resume" of a login ask in place with no inert time. Apply the same inert rule to the banner when it changes from free to an ask or from one ask to another.
12. **B3-3 (nit).** A drag on the Watch area starts a take-over. Use a Gesture Handler tap with a small max distance for the run screen and the lab target. Drop the run screen regex guard (C3-7), and keep the layer guard.
13. **B3-5 (nit).** `ChatScreen` closes the product sheet only for a shown page. Close it also when `surfaceOf(state).kind` is not `none`.
14. **A3-4 and B3-6 (nit).** The trace cannot tell a disabled button or an inert card from a lost touch. In Debug, log a touch on the sheet content container with the card key, `live` and the time, and log each sheet state change (`open`, `inert`, key).

### Docs and CI (lead)

15. **C3-18, C3-15, C3-8, C3-9 (nit).** Update the spec body (invariants 10 and 18, `layerOf`, `choicesOf`, the normalization block, the S5 and M11 back-pointers), add a row for `ae938cb`, and add rows N22-R63 and later for this round. Add the four commit-message corrections.
16. **CI.** Drop the branch filter on `pull_request` in `app-tests.yml` and add `timeout-minutes: 20`.

## Accepted, not fixed

- **B3-4.** The Watch page does not move with the stack transition. Visual only, and the page takes no touch. Record in the spec.
- **C3-17.** The hand-back banner is a touch target over the Watch clip during the resume of a held ask. B2-2 asked for the exits during the hand-back. The window is one resume call. Record in the spec.
- **A3 below the bar.** A failed mount read (`no_view`) during a hold releases the held ask, and a waiting Start opens its resume in the same reduce. The trigger needs `view_mounted` during a hold, which the layer sends once per store. Record in the spec as a known gap.
- **C3-13 rest.** The decoded Start outcome and the Watch target live in two places. Record.

## Noted

- B3 traced the root layout, the HeroUI portal, the run route, the Start card, the composer lock, sign-out and the Release bundle. No finding. The device run of the signed-in path still needs the owner's sign-in.
- B3 confirms that the Release bundle has none of the five trace strings and no lab string.
- A3 found no path that sends two answers for one ask, an answer after an abort, `approved` for `commit_method_selected`, `confirmation_seen`, or `resolved` without the reply of its own resume.
