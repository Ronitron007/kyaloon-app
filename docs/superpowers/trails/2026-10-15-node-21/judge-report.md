# Node 21 judge report (owner J)

Owner J wrote the exactly-once tests against a client it did not write. Commits `71b8266` and `1624d56` on branch `abhay/node-21-judge`, merged in `ab56c53`. This file keeps the report of that run, which existed only as a task notice.

## Result

- The client passed every exactly-once property. P1 to P5 held with the default seed and with `FC_SEED=20261015`.
- The 100-call property ran 100 scripts of exactly 100 calls and up to 200 faults. The short property ran 1,000 scripts of 1 to 12 calls. Each script also picked a SQL delay of 0 to 3 event-loop turns.
- A separate soak ran 9,900 scripts on 3 seeds, all clean.
- The kill test killed the process inside each SQL write of three scenarios: `browser_step`, `browser_step` with async SQL, and `request_handoff`. It also killed while a step was held, while a Start load was held, while a UI sheet was open, and between the store and the send.

## Proof that the tests catch faults

J planted nine faults in `agentClient.ts`, one at a time, and the suite caught all nine: re-execute on a redispatch, send before store, step before claim, a new submission on resend, send on a dead link, settle on send, step again in the reconcile, no key queue, and load before claim.

## The rig

The client owner's rig could not judge this rule. It killed only between settle rounds, it dropped a send on a dead link with no record, and `node:sqlite` resolved too early to race a redispatch. So `world.ts` has its own plumbing. A kill there happens inside write k.

## Bug found

One liveness bug: after a restart, a user `start()` before the ready-link reconcile stopped the recovery of a granted Start with no row. The Start stayed open until a reconnect or the 10-minute Worker expiry. Nothing ran twice. Fix owner F1 fixed it in `d6ba608`, and the test is now a plain `it`.

## Not expressed as a test

P5b holds only by construction, because the world plays the session. The session tests own that rule. P3 does not check `observe`. The command language has no Worker `expire`, cloned installs, contract-mismatch links, `app_background` replies or `native_unresponsive`. Nothing judges `holds()` or the keep-alive.
