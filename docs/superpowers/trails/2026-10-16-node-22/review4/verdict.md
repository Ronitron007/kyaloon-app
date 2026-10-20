# Node 22 review round 4: lead verdict

Date: 2026-10-17. Range: the round-3 fix commits `03bd06f..7a052f2` plus `dfcb7f3`. Reviewers, both Opus xhigh: D4 (model, store and safety: 2 warnings, 3 nits, 7 of 8 items FIXED, item 1 PARTLY), E4 (views, layer, lab, CI and test truth: 3 warnings, 8 nits, items 11, 12, 13, 16 FIXED, items 9, 10, 14, 15 PARTLY). No critical finding. Safety on the final code holds, except the stopped-hold rule (D4-1).

## Act on

### Model (lead, done in `fix(agent-ui): keep a stopped hold under a new ask`)

1. **D4-1 (warning).** A stopped hold moved to a new ask, and that ask's end handed the page back with no Close. Decision (b): the stopped hold survives under the new ask and returns when the ask ends. Row A2 moves a hold only while no ask is held. Regression tests D4-T1 and D4-T2.
2. **D4-2 (warning).** R53 counted any exit from `user` as kept. Now it names the exits: `free_resume`, a native `agent` event, or a mode reply. The M3 `no_view` read stays the one listed gap.
3. **D4-3 (nit).** P1 also runs from three seeded start states.
4. **D4-4 (nit).** The frame property skips only the N22-R71 window, not every step with an event in flight. The R8 defect still fails it.
5. **D4-5 and the pass-order note.** The worker phase drops its unused request. The Start send needs control `agent`.

### Views, layer, lab (owner fix4-views)

6. **E4-W1 (warning).** The total and the flags sit below the fold while "I will pay" shows. A pinned block between the body and the footer holds them. The scroll indicator flashes on mount.
7. **E4-W2 (warning).** VoiceOver cannot reach the card: `accessible={false}` on the sheet content.
8. **E4-N1.** Dismiss the React Native keyboard when the sheet opens. The web page keyboard stays open (recorded).
9. **E4-N2.** Key the banner button row by the ask key.
10. **E4-N3.** The banner gets the touch trace, and the free button gets the press trace.
11. **E4-N4.** A card that opens within 1000 ms of a close is inert for 300 ms.
12. **E4-N5.** The layer guard forbids `WatchTarget`.
13. **E4-N6.** The Watch tap allows a long press (`maxDuration` 60 s).
14. **E4-N7.** A footer test with a pending mode call.

### Docs (lead, done in `b1c1f51`)

15. **E4-W3.** The accepted list counts 16 surviving component mutations, not three.
16. **E4-N8.** CI is advisory: `main` has no required checks. Owner step recorded.

## Accepted, not fixed

- **D4 below the bar.** The node 21 pending-start re-send carries the cap of the first send. The Worker checks the cap. Node 21 code.
- **D4 N22-R71 window.** PR #29 removes it with the mode generation counter.
- **E4-W3 root.** Node tests cannot render, so component-level changes have no test. The device run covers them, and each device-check item names its component.

## Noted

- D4: one answer per ask, no answer after an abort, no `approved` for commit, no `confirmation_seen`, `resolved` only after its own resume, no `start()` before a grant, caps clamped at send time, one holder: all hold at 9000 runs. The store change is sound: a `start` is always last in its batch.
- E4: no flaky test. CI passes with wide margins, and 60 random property seeds pass.
