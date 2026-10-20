# Owner fix3-model: items 1 to 8 of the verdict

Worktree: `/Users/abhaygodara/Documents/Projects/kyaloon-app/.worktrees/abhay/node-22-fix3-model`, branch `abhay/node-22-fix3-model`, cut from `03bd06f`. Read `.audit/review3/fix-brief-common.md` first.

You own: `src/components/agent/agent-ui-state.ts`, `agent-ui-reduce.ts`, `agent-ui-select.ts`, `agent-ui-frame.ts`, `agent-ui-model.ts` (the barrel), `agent-ui-store.ts`, `agent-ui-copy.ts`, `agent-ui-model.test.ts`, `agent-ui-store.test.ts`, `agent-ui-copy.test.ts`, `src/agent/client/testing/fake-native.ts` and its tests. The views owner owns `agent-ui-view.ts`, `agent-ui-trace.ts`, every `.tsx`, `control-seeds.ts`, `lab-worker.ts`, `scripts/agent-lab/` and the view, layer and trace tests. If you must rename an export that a `.tsx` file imports, keep the old name exported too and say so in the report.

## Item 1: one holder, and a stopped hold ends only on Close (A3-2, C3-16)

The decision: an answer ends a free hold and the hold of the answered ask. A stopped hold ends only on Close (`free_resume`). Rules to change in `agent-ui-reduce.ts`:

- `answered` (line 94): clear `control.hold` only when the answered ask is held (`isHeld(ask)`) or the hold is `free`. Keep a `stopped` hold.
- `askOpened` row A2 (line 125): an ask takes the user hold only when `state.modeCall === null` and no ask is held.
- `canChoose` in `agent-ui-select.ts` (line 39): a choice that needs a mode call is allowed only when no other ask is held.
- `askReplied`, the `take_over` branch (line 155): if another ask is already held, do not hold this one. Set it back to `asking` with `notice: null`.

Tests to add in `agent-ui-model.test.ts`, before the fix:
- A3 T6: free hold, payment ask in `asking`, `pay` opens the take-over call, a login ask opens during the call, the reply `user`. Assert one held ask only.
- A3 T5: a stopped hold on chat A, an address ask from chat B opens, Approve. Assert the stopped hold stays and no `resume` effect.
- C3 probe: a free hold, a `confirm_listing` ask opens, "Use this listing". Assert `[resume, answer]` and no hold (the free hold ends).
- Property P1: over random scripts, no state has two held asks, and no state has a held ask and a non-null `control.hold`.
- Property R53: a `stopped` hold ends only by `free_resume`.

Reviewer A3's scratch tests are at `/private/tmp/claude-501/-Users-abhaygodara-Documents-Projects-RealDose/1f9b3e9d-5c7a-4ac0-9a96-66f9ac2e1fed/scratchpad/A3/props.test.ts`, group "A3 round 3 scratch". Copy the scripts, not the file. Mutation for the proof: restore `withHold(rest, null)` for every user mode in `answered`.

## Item 2: the late `user` reply (A3-1)

`askReplied` line 148: replace `state.agent !== 'running'` with the `pageKept` test for the chat of the owner: `!(state.agent === 'running' && watchedStatus(state, owner.chatId))`. Test: A3 T1 in both orders (the reply before the abort, and after). Both orders end with a `take_over` presentation and a `stopped` hold.

## Item 3: the store checks the Start phase before `start()` (A3-3)

`agent-ui-store.ts` lines 142 to 165. Before the store calls `deps.agent.start`, read the current phase of `effect.key`. Skip the call when the phase is not `{ kind: 'starting', wait: 'worker' }`. Also make a `start` effect not block the batch: run it and continue to the next effect. Keep the order of the other effects. Test in `agent-ui-store.test.ts`: two chats with waiting Starts, one resume reply `agent`, Cancel on chat B while the first `start()` is still open. Assert the native calls do not include `start chat-b`, and that `start chat-b` would otherwise go out before the first settles. Reviewer A3's `batch.test.ts` in the same scratch folder shows the setup.

## Item 4: a dedicated cap property (C3-5)

In `agent-ui-model.test.ts` add a property: a random open Start with a random cap, a random snapshot that lowers the cap at a random point before the resume reply, then the reply. Assert the `start` effect carries the lowered cap. Proof: revert `ae938cb` (send `stored.request`), the property must fail on most seeds, not 1 in 20.

## Item 5: a Start that waits during a free hold and a stopped hold (C3-6)

Two example tests: a free hold with a Start in wait `mode`, and a stopped hold with the same. Assert no `resume` effect with a `start` owner while the hold exists, and that the Start goes out after the hold ends. Proof: the mutation `start_holds_ask_only` (wait only for a held ask) must fail both.

## Item 6: a 30 s timeout on the C6 property (C3-3)

`agent-ui-model.test.ts` line 1035: `it(name, { timeout: 30_000 }, fn)`.

## Item 7: the waiting Start phases carry no request (C3-11)

`agent-ui-state.ts` line 228. Split the `starting` phase: `{ kind: 'starting'; wait: 'consent' | 'mode'; chatId; toolUseId }` and `{ kind: 'starting'; wait: 'worker'; request: StartRequest }`. Update `waitingFor`, `startTapped`, `consentAgreed`, `consentSaved` and `startsSent`. Delete the dead `request === null` branch (line 344), or keep it only if the type needs it. The typecheck is the proof. Update the test that asserts `request: B_REQUEST` on a waiting phase.

## Item 8: small hygiene (C3-12, C3-10, C3-13, C3-14)

- `startsSent` line 338: `state.control.mode === 'unknown'`.
- Drop `export` from `WATCH_FRACTION`, `HIDDEN_PLACEMENT` (keep the type export if a test needs it), `PAYMENT_FLAGS`, `HANDOFF_FAMILY`, `APPROVAL_FAMILY`. Check that no test imports them first.
- `BANNER_COPY` in `agent-ui-copy.ts`: `as const satisfies Record<string, string>`, no hand-written key list.
- Rename `openAskOf` to `askOrAnswerOf` in `agent-ui-state.ts`, `agent-ui-reduce.ts` and the tests. Keep `openAskOf` out of the barrel unless a `.tsx` file imports it.
