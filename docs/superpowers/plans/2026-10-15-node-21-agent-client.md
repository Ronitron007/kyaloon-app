# Node 21 · Phone agent client: implementation plan

**Goal:** The phone turns one device tool call into exactly one acknowledged `tool_result`. The rule holds across socket drops, token renewals, redispatches, background, take-over and app kills.

**Spec:** `docs/superpowers/specs/2026-10-15-node-21-agent-client-design.md`. The ids N21-D1 to N21-D52 refer to it. Grounding: `docs/superpowers/specs/2026-10-15-node-21-agent-client-context.md`.

**Base:** `origin/main` at `fdb9f79`. **Branch:** `abhay/node-21-agent-client`. **Worktree:** `/Users/abhaygodara/Documents/Projects/kyaloon-app/.worktrees/abhay/node-21-agent-client`.

**Second repo:** kyaloonAI, PR #43, branch `abhay/node-14-browser-tools`, worktree `/Users/abhaygodara/Documents/Projects/kyaloonAI/.worktrees/abhay/node-14-browser-tools`. Owner W only.

## How to run this plan

1. Read the spec in full before your first task.
2. Read the context document, sections 4, 5 and 7, before your first task.
3. Read the repo `CLAUDE.md` before your first task.
4. Work only in your own worktree. Edit only the files that your owner section names.
5. Write the failing tests of a task first. Run them and see them fail for the right reason.
6. Write the code until the tests pass.
7. Run the gate commands of the task. Every gate must pass.
8. Commit after each green task. Write the message to a file and run `git -C <worktree> commit -F <file>`.
9. End each commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
10. Prefix every git command with `git -C <worktree path>`. Check the branch before each commit.
11. Never use `git commit --no-verify`. If the comment hook stops a commit, run its `--fix` command, then stage again.
12. Never push. Never open a PR. The parent merges, pushes and opens the PRs.
13. Do not use Fable, Sonnet or Haiku models for any part of this work.
14. Never edit `src/agent/contracts/`. Import the contract through `src/agent/agent-contracts.ts`.
15. Write no code comments in TypeScript, JavaScript or Swift.
16. Use strict TypeScript. No `as any`, no `@ts-ignore`, no non-null escape that hides a real gap.
17. Write prose in docs and commit messages in ASD-STE100 style.

**Gate commands (app).**

```bash
npm run typecheck
npm test
npm run lint:comments:ts -- --all
```

Run `npm run lint:comments:swift -- --all` too if a task changes a Swift file. This plan changes no Swift file.

**Gate commands (Worker, owner W only).**

```bash
pnpm typecheck
pnpm test
pnpm contracts:check
```

**Rules that every task keeps.**

- Each test names the defect that it catches. A test asserts an observable result, a row, a frame or a log entry. It does not count calls of an internal function.
- Tests import `src/agent/client/*` files directly, never `production.ts` and never `expo-sqlite`.
- A test that needs SQLite uses `nodeSqlPort` from the test kit, with `:memory:` or a temp file.
- No test imports `src/lib/chat-api.ts`. It loads `expo-crypto` and `supabase` at import (judge fact 10).

## Owners and parallel work

| Owner | Runs | Worktree and branch | Tasks |
|---|---|---|---|
| K | first, alone | the node 21 worktree, branch `abhay/node-21-agent-client` | K1 to K3 |
| L | parallel, after K | `.worktrees/abhay/node-21-ledger`, branch `abhay/node-21-ledger` | L1 |
| R | parallel, after K | `.worktrees/abhay/node-21-results`, branch `abhay/node-21-results` | R1 |
| S | parallel, after K | `.worktrees/abhay/node-21-session`, branch `abhay/node-21-session` | S1 to S3 |
| W | parallel, after K | kyaloonAI `.worktrees/abhay/node-21-worker-rebind`, branch `abhay/node-21-worker-rebind` from `abhay/node-14-browser-tools` | W1 |
| H | parallel, after K | `.worktrees/abhay/node-21-lab`, branch `abhay/node-21-lab` | H1, H2 |
| C | alone, after L, R, S and H merge | the node 21 worktree | C1 to C5 |
| J | alone, after C | `.worktrees/abhay/node-21-judge`, branch `abhay/node-21-judge` | C6, C7 |
| P | alone, after C | the node 21 worktree | P1 to P3 |

The app worktrees above are under `/Users/abhaygodara/Documents/Projects/kyaloon-app/`. The parent cuts each branch from `abhay/node-21-agent-client` after K merges:

```bash
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app worktree add .worktrees/abhay/node-21-ledger -b abhay/node-21-ledger abhay/node-21-agent-client
npm --prefix /Users/abhaygodara/Documents/Projects/kyaloon-app/.worktrees/abhay/node-21-ledger ci
```

The parent does the same for `node-21-results`, `node-21-session` and `node-21-lab`. For W:

```bash
git -C /Users/abhaygodara/Documents/Projects/kyaloonAI worktree add .worktrees/abhay/node-21-worker-rebind -b abhay/node-21-worker-rebind abhay/node-14-browser-tools
pnpm --dir /Users/abhaygodara/Documents/Projects/kyaloonAI/.worktrees/abhay/node-21-worker-rebind install --frozen-lockfile
```

**Why this split.** K writes every type that two owners share, so the parallel owners agree on one interface. K also makes the only lockfile change, so no parallel owner touches `package-lock.json`. L, R, S, W and H edit disjoint files. C needs the ledger, the builder, the session port and the lab worker. P needs the client.

**File ownership.** An owner edits only the files in its row. No owner edits a file that no row names.

| Owner | Files it may create or edit |
|---|---|
| K | `package.json`, `package-lock.json`, `src/lib/chat/stream/ChatTransportSession.ts`, `src/agent/client/api.ts`, `src/agent/client/sql.ts`, `src/agent/client/contract.ts`, `src/agent/client/contract.test.ts`, `src/agent/client/index.ts`, `src/agent/client/testing/log.ts`, `src/agent/client/testing/sql-node.ts`, `src/agent/client/testing/fake-native.ts`, `src/agent/client/testing/fake-worker.ts`, `src/agent/client/testing/kit.test.ts` |
| L | `src/agent/client/ledger.ts`, `src/agent/client/ledger.test.ts` |
| R | `src/agent/client/results.ts`, `src/agent/client/results.test.ts` |
| S | `src/lib/chat/stream/direct-frames.ts`, `direct-frames.test.ts`, `worker-frames.ts`, `worker-frames.test.ts`, `DirectChatSession.ts`, `DirectChatSession.agent.test.ts`, `src/lib/chat/agent-binding.ts`, `src/lib/chat/agent-binding.test.ts`, `src/lib/chat-api.ts` |
| W | kyaloonAI `src/direct/agent.ts`, `src/durable-objects/chat-direct.ts`, `tests/direct/agent.test.ts`, `tests/buying/start.test.ts` |
| H | `src/agent/client/testing/lab-worker.ts`, `src/agent/client/testing/lab-worker.test.ts`, `scripts/agent-lab/worker.mjs`, the `scripts` block of `package.json`, `src/agent/client/expo-sql.ts`, `src/agent/lab/AgentLab.tsx`, `src/agent/lab/lab-auth.ts`, `src/agent/lab/lab-auth.test.ts`, `app/(dev)/agent-lab.tsx` |
| C | `src/agent/client/agentClient.ts`, `src/agent/client/index.ts`, `src/agent/client/agentClient.{delivery,reconcile,ack,start,control,session,socket}.test.ts`, `src/agent/client/boundary.test.ts` |
| J | `src/agent/client/testing/world.ts`, `src/agent/client/agentClient.property.test.ts`, `src/agent/client/agentClient.kill.test.ts`, `src/agent/client/agentClient.notion.test.ts` |
| P | `src/agent/client/production.ts`, `app/_layout.tsx`, `src/components/chat/ChatProvider.tsx`, `src/agent/lab/AgentLab.tsx`, `.env.example`, `CLAUDE.md` |

**Merge order and the parent gate.**

1. K commits on the node 21 branch. The parent runs the app gates, then cuts the five branches.
2. The parent merges L, R, S and H into `abhay/node-21-agent-client` with `git merge --no-ff`, in the order that they finish. The parent runs the app gates after each merge.
3. W merges into `abhay/node-14-browser-tools` with `git merge --no-ff`. The parent runs the Worker gates there. The parent does not push until the owner says so.
4. C runs on the node 21 branch. The parent runs the app gates twice after C, with two seeds of the property tests: the default seed and `FC_SEED=20261015`.
5. P runs on the node 21 branch. The parent runs the app gates, the release bundle check and the simulator run.

---

## K1. Dev dependencies

**Goal:** Add the test and lab tools before any parallel owner starts (N21-D38, N21-D39, N21-D43).

**Files.** `package.json`, `package-lock.json`.

**Build.**

1. Run this command in the node 21 worktree:

   ```bash
   npm install --save-dev --save-exact fast-check@4.10.2 @fast-check/vitest@0.5.0 @types/node@26.6.4 ws@8.22.0
   ```

2. Run `grep -c '"node_modules/@rolldown/binding-' package-lock.json`. It must print 15.
3. Only if it does not print 15: delete `node_modules` and `package-lock.json`, run `npm install`, and run the check of step 2 again. Do not rebuild the lockfile when the check passes, because a rebuild moves many transitive versions.
4. Run `npm ls fast-check @fast-check/vitest @types/node ws` and check the four versions.
5. Run `git -C <worktree> diff --stat package-lock.json`. Write each changed top-level version into the commit message.
6. Check the licenses: `fast-check` and `@fast-check/vitest` are MIT, `ws` is MIT, `@types/node` is MIT.

`@types/node` is a transitive dependency today (`npm ls @types/node` shows it under `@jest/types`). TypeScript loads it because `tsconfig.json` sets no `types` list. The test kit imports `node:sqlite`, so the type check must not depend on a transitive package. Pin the version that the lockfile resolves today, 26.6.4. Use only `node:sqlite` APIs that Node 22.18 has: `DatabaseSync`, `exec`, `prepare`, `run`, `all`, `close`.

`ws` is a transitive dependency today (8.22.0 under `@expo/cli`). The scripted Worker imports it, so pin it as a direct dev dependency. The lab needs no `@types/ws`, because `worker.mjs` is JavaScript, and `tsconfig.json` does not include `.mjs` files.

**Tests first.** None. The gates are the test.

**Verify.**

```bash
grep -c '"node_modules/@rolldown/binding-' package-lock.json
npm run typecheck
npm test
```

The test count must equal the baseline: 47 files and 1532 tests (`.audit/node-21.todo.md`).

**Commit.** `build(deps): add fast-check, @fast-check/vitest, @types/node and ws as dev dependencies`

**Implements:** N21-D38, N21-D39, N21-D43.

## K2. Shared port types and the contract reference

**Goal:** Write every type that two or more owners share (N21-D27, N21-D34, N21-D22, N21-D37).

**Files.**

- Edit `src/lib/chat/stream/ChatTransportSession.ts`: add `AgentClaim`, `AgentLink`, `SessionAgent` exactly as in the spec section "Type sketch: the session port".
- Create `src/agent/client/api.ts`: the types of the spec section "Type sketch: `src/agent/client/api.ts`".
- Create `src/agent/client/sql.ts`: `SqlValue`, `SqlPort`.
- Create `src/agent/client/contract.ts`: `AGENT_CONTRACT: ContractId`, from `src/agent/contracts/contracts.lock.json` with a JSON import (`resolveJsonModule` is on in `node_modules/expo/tsconfig.base.json`).
- Create `src/agent/client/index.ts`: re-export the types of `api.ts`, `SqlPort`, `SqlValue` and `AGENT_CONTRACT`.
- Create `src/agent/client/contract.test.ts`.

**Tests first** (`src/agent/client/contract.test.ts`).

| Test | Defect it catches |
|---|---|
| `AGENT_CONTRACT names this contract and the hash of the lock` | A zero hash, as in `src/agent/browser/lab.ts:6`, reaches production. |
| `AGENT_CONTRACT.hash equals the hash computed from the mirror files` (reuse the method of `src/agent/agent-contracts.test.ts:20-30`) | A stale lock gives a contract mismatch on every socket. |
| `ControlAnswer value types equal the contract result types` (`expectTypeOf` for each tool) | A hand-listed enum drifts from the contract (N21-D22). |

**Build.** Write the types and the constant. No runtime code other than `AGENT_CONTRACT`.

**Verify.** The app gates.

**Commit.** `feat(agent): add the agent client port types and the contract reference`

**Implements:** N21-D22, N21-D27, N21-D34, N21-D37.

## K3. The test kit

**Goal:** Build the harness that every later task uses: a real SQLite port, a fake native browser from the golden pairs, and a pure fake Worker (N21-D38, N21-D40).

**Files.** `src/agent/client/testing/log.ts`, `sql-node.ts`, `fake-native.ts`, `fake-worker.ts`, `kit.test.ts`.

**Shapes.**

```ts
export type LogEntry =
  | { readonly kind: 'sql'; readonly process: number; readonly sql: string; readonly params: readonly SqlValue[] }
  | { readonly kind: 'native'; readonly process: number; readonly op: 'configureTask' | 'loadUrl' | 'observe' | 'step' | 'clearTask'; readonly id: string | null }
  | { readonly kind: 'send'; readonly process: number; readonly connectionId: string; readonly text: string }

export interface SharedLog {
  readonly entries: LogEntry[]
  push(entry: LogEntry): void
}

export interface NodeSqlPort extends SqlPort {
  killAfterWrites(count: number): void
  readonly writes: number
  close(): void
}

export function nodeSqlPort(path: string, log: SharedLog, process: number): NodeSqlPort {
  throw new Error('not implemented')
}

export interface FakeNative {
  forProcess(process: number): AgentBrowserNative
  kill(process: number): void
  release(id?: string): void
  touch(afterAction: number): void
  failNext(code: NativeErrorCode | 'invalid_reply' | 'native_unresponsive'): void
  steps(toolUseId: string): number
  loads(requestId: string): number
}

export function createFakeNative(log: SharedLog): FakeNative {
  throw new Error('not implemented')
}

export interface WorkerOut {
  readonly connectionId: string
  readonly frame: Record<string, unknown>
}

export interface FakeWorker {
  openSocket(): WorkerOut
  receive(connectionId: string, text: string): readonly WorkerOut[]
  closeSocket(connectionId: string): void
  createTask(spec: TaskSpec): readonly WorkerOut[]
  issue(name: 'browser_step' | ControlTool, input: unknown): { readonly toolUseId: string; readonly out: readonly WorkerOut[] }
  expire(toolUseId: string): readonly WorkerOut[]
  loseNextAck(): void
  openCalls(): readonly string[]
  dispositions(toolUseId: string): readonly string[]
  acceptedPayloads(toolUseId: string): readonly unknown[]
}

export function createFakeWorker(options: { readonly chatId: string; readonly newId: () => string; readonly now: () => number }): FakeWorker {
  throw new Error('not implemented')
}
```

**Build.**

1. `nodeSqlPort` opens `new DatabaseSync(path)`. `run` uses `prepare(sql).run(...params)` and returns `{ changes: Number(result.changes) }`. `all` uses `prepare(sql).all(...params)`. A statement with no params uses `exec`.
2. Each `run` pushes a `sql` entry before it returns. After `killAfterWrites(k)`, the port closes the handle after k more `run` calls. Each later `run` or `all` throws `Error('killed')`.
3. `createFakeNative` loads the golden files with `import.meta.glob('../../../../modules/agent-browser/golden/*.json', { eager: true, import: 'default', query: '?raw' })`, as `src/agent/browser/nativeGolden.test.ts:18` does. For `step`, it picks the reply whose request has the same action types and count. Else it builds a reply of every action `ok` from `StepReply.navigate-ok.json` with the right count.
4. The fake holds each reply until `release`. A killed process never resolves its pending calls, and its new calls reject.
5. `touch(afterAction)` makes the next step reply follow `StepReply.takeover.json`: `ok` up to `afterAction`, then `refused_user_control/user_control`, and a withheld page.
6. `failNext(code)` makes the next native call reject with `{"error":"<code>"}` for native codes. For `invalid_reply` it returns a reply that fails its schema. For `native_unresponsive` it never resolves.
7. `createFakeWorker` models one chat. It sends `session_ready` with `agent: { protocol: 1, contracts: AGENT_CONTRACT }`. On a `resume` with a hello it sends `resume_begin`, `resume_complete` with `agent: { status: 'ready', contracts }` and `task`, then rebinds the live task of the same executor (the Worker fix), then redispatches each open issued call with `pending: true`.
8. For a `tool_result`, it runs `parseContract('BuyingToolResultFrame', frame)`, `validateToolResultForCall(frame, persisted)`, the submitter check of `decideExecutorAuthorization` (C:3729), and `decideSubmission` (C:3778). The digest is the string `submissionDigestInput(frame)` (C:3652). It sends the ack or the error frame, as `W:src/direct/results.ts:85-146` does.
9. For `task_start`, it checks the request with `parseContract('TaskStartRequest', …)`, binds the executor and the connection, and sends `task_start_granted`. A retry with the same `request_id` gets `replayed: true` with the current connection.
10. For `heartbeat`, it answers `executor_mismatch` with no ID when the connection is not bound.
11. Every frame that the fake sends must pass `parseContract` for its schema.

**Tests first** (`src/agent/client/testing/kit.test.ts`).

| Test | Defect it catches |
|---|---|
| `nodeSqlPort runs a STRICT WITHOUT ROWID table and ON CONFLICT DO NOTHING gives changes 1 then 0` | The port hides the SQL guard result. |
| `nodeSqlPort converts a bigint changes value to a number` | A `bigint` breaks the `=== 1` checks. |
| `killAfterWrites(2) lets two writes pass and throws on the third write and on a read` | A dead process keeps writing. |
| `a kill inside BEGIN rolls back the open transaction after a reopen` | A half migration survives a kill. |
| `each run appends one sql entry in order` | The order property P3 reads a wrong log. |
| `the fake native answers each golden StepRequest with its StepReply` | The fake drifts from Swift. |
| `the fake native counts steps per tool_use_id across processes` | P1 cannot see a second step after a kill. |
| `a killed process never resolves its pending step` | A dead process delivers a late reply. |
| `touch(2) on a 4-action step gives ok, ok, refused_user_control, refused_user_control and a withheld page` | The take-over test uses a wrong shape. |
| `failNext gives each AgentBrowserError code through createAgentBrowser` | The D3 tests cannot reach a code. |
| `the fake Worker acks a valid result accepted, then duplicate for the same frame` | The fake does not run `decideSubmission`. |
| `the fake Worker answers turn_conflict for the same turn_id with other content` | I13 goes untested. |
| `the fake Worker acks rejected for a payload that fails validateToolResultForCall` | A bad builder passes the property tests. |
| `the fake Worker redispatches the open call with pending: true after a resume of the bound executor` | Recovery goes untested. |
| `the fake Worker refuses a result from a connection that the task does not bind` | Gap 3 goes untested. |
| `every frame that the fake Worker sends passes its contract schema` | The lab Worker speaks a wrong frame. |

The kit tests build valid result frames with the `phoneResult` method of `src/agent/browser/nativeGolden.test.ts:41-50`. They do not import `results.ts`.

**Verify.** The app gates. `npm test` prints one `ExperimentalWarning` for `node:sqlite`. That is expected.

**Commit.** `test(agent): add the agent client test kit with a node:sqlite port, a fake native browser and a fake Worker`

**Implements:** N21-D38, N21-D40.

---

## L1. The call ledger

**Goal:** The SQLite ledger with the frozen version 1 schema and one guarded statement per transition (N21-D11 to N21-D14, N21-D16, N21-D31).

**Files.** Create `src/agent/client/ledger.ts` and `src/agent/client/ledger.test.ts`.

**Build.** Follow the spec sections "The ledger schema", "The ledger statements" and "Type sketch: `src/agent/client/sql.ts` and `ledger.ts`".

1. `MIGRATION_1` holds the exact DDL of the spec. Never change it after this task.
2. `openUserLedger` runs the pragmas, checks `PRAGMA user_version`, migrates inside `BEGIN` and `COMMIT`, binds, prunes, loads or creates the executor ID, reads `chatsToOpen`, and loads the owed map.
3. Throw `LedgerTooNew` for a `user_version` above 1.
4. `storeFrame` runs the upsert of the spec. Throw `LedgerRefused` when it changes zero rows.
5. Parse each SQL row at the boundary. Throw on a row that does not parse.
6. Write the owed map only in `openUserLedger`, `storeFrame` and `settle`, after the SQL write.
7. Catch no SQL error. Let each one propagate.

**Tests first** (`src/agent/client/ledger.test.ts`, on `nodeSqlPort(':memory:')` unless a test reopens).

| Test | Defect it catches |
|---|---|
| `open migrates once and sets user_version 1` | A second open runs the DDL again and fails. |
| `open refuses user_version 2 with LedgerTooNew` | An old app writes into a newer schema. |
| `sqlite_version is 3.37 or later` | `STRICT` fails on an old engine. |
| `the executor ID is created once per user and read on reopen` (temp file) | A relaunch makes a new executor ID and strands the task. |
| `opening as another user deletes the first user and, by the cascade, the calls` | One account reads the rows of another (constraint 23). |
| `claim twice gives claimed, then the record` | A repeated delivery claims twice. |
| `storeFrame on a receipt row writes the frame` | The result is not durable before the send. |
| `storeFrame with no row inserts the receipt and the frame in one statement` | A Start cancel before the grant stores nothing (C3-1). |
| `a second storeFrame throws LedgerRefused and keeps the first frame` | Two result texts for one call. |
| `storeFrame with another task_id throws LedgerRefused` | A frame lands on the wrong task. |
| `storeFrame with another call_json throws, unless it equals conflict_json` | A frame for an unknown input lands on the row. |
| `storeFrame on a task_final row throws LedgerRefused` | A frame lands on a closed row. |
| `settle needs the stored submission_id and works once` | A stale ack settles a newer frame. |
| `settle returns false for a repeat and leaves owes true only while unsettled` | The keep-alive drops a chat with an owed frame. |
| `closeFinal settles only a receipt-only row` | A row with an unsent frame closes and the call stalls. |
| `raw SQL that settles a frameless row with a Worker value fails the CHECK` | The schema lets a settled row lose its frame. |
| `raw SQL that writes a frame without a submission fails the CHECK` | A resend with no submission ID. |
| `every ToolResultAck disposition and every Settlement value passes the CHECK` | The frozen DDL and the TS type drift. |
| `recordConflict writes once and only for another input` | The first conflict is overwritten. |
| `the prune deletes settled rows older than 7 days and keeps unsettled rows` | An unacked result is lost (node 06 design line 599). |
| `the prune deletes a task_final row older than 7 days` | Receipt-only rows of final tasks grow forever. |
| `forget deletes the executor row and every call row of the user` | Sign-out leaves rows (N21-D6). |
| `chatsToOpen lists chats with open rows or rows newer than 2 hours` | A relaunch does not reopen the task chat. |
| `open(chat) returns only unsettled rows of that chat and user` | The reconcile touches another chat. |
| `a row that does not parse makes open throw` | The client guesses a record. |
| `an SQL error from the port propagates out of each method` (kill switch) | A swallowed storage error hides a lost receipt. |

**Verify.** The app gates.

**Commit.** `feat(agent): add the call ledger on SQLite with one guarded statement per transition`

**Implements:** N21-D11, N21-D12, N21-D13, N21-D14, N21-D16, N21-D31.

## R1. The result builder

**Goal:** The pure mapping from native outcomes and UI answers to one contract-valid frame (N21-D3, N21-D21, N21-D49).

**Files.** Create `src/agent/client/results.ts` and `src/agent/client/results.test.ts`.

**Build.** Follow the spec section "Type sketch: `src/agent/client/results.ts`".

1. `buildResultFrame` walks the ladder. It returns the first rung that passes `parseContract('BuyingToolResultFrame', frame)` and `validateToolResultForCall(frame, persisted)`.
2. It throws when no rung passes. A test proves that the last rung of each ladder passes.
3. `fromReply` rewrites `ref` and `target_id` of each result with `actionEcho` (C:2119).
4. `fromReply` appends `renderLastSection` unless the page is withheld.
5. `tsPage` renders an unavailable page at `UNAVAILABLE_URL` with `renderObservation` (C:2821).
6. Import `ControlTool`, `AnswerFor` from `./api`. Do not repeat a contract enum.

**Tests first** (`src/agent/client/results.test.ts`).

| Test | Defect it catches |
|---|---|
| `every golden StepReply pair gives a frame that passes the frame schema and validateToolResultForCall` | The Worker closes the call `invalid_result` (constraint 8). |
| `the take-over pair gives ok, ok, refused_user_control, refused_user_control, a withheld page and no [last]` | D51 breaks, or I07 fails on a withheld page. |
| `invalid_request and invalid_call give rejected invalid_call with [last] rejected=invalid_call` | A bad call becomes "every action not_run" and fails I05. |
| `no_running_task gives rejected no_running_task` | A wrong reject reason. |
| `busy and no_view give not_sent at index 0 and after_failure after it` | A shape that fails I05 for two or more actions. |
| `invalid_reply gives every action outcome_unknown invalid_result` | The phone claims `not_run` for actions that ran (N21-D3). |
| `native_unresponsive gives every action outcome_unknown no_response` | Same as above. |
| `toStepRequest resolves a navigate target_id to the target URL and sets deadline_ms 30000` | Swift refuses a `target_id` without a `url` (C:3858-3874). |
| `toStepRequest returns null for an unknown target_id` | A step runs with a guessed URL. |
| `a new_tab with target_id gets its echo from the call` | I04 fails on the missing echo (context 5.2 rule 3). |
| `an oversize reply falls back to unknown invalid_result with a short page` | A frame above 65,536 bytes closes the socket. |
| `the last rung of each ladder passes for each tool` | `buildResultFrame` throws in production. |
| `a started result with an out-of-scope page uses the unavailable snapshot` | The Worker refuses the Start result. |
| `a started result with a null page uses the unavailable snapshot` | A `loadUrl` error stalls the Start (synthesis 3). |
| `a started result carries the grant settings, target and contracts` | The Start check fails on settings or hash. |
| `a cancelled Start result passes with the contracts of the task` | Cancel and recovery send an invalid frame. |
| `each confirm_listing decision gives a valid frame` | A control answer fails I04. |
| `request_handoff resolved passes with a page and without a page` | The handoff stalls when the observe fails. |
| `stop_at_payment confirmation_seen with a non-confirmation page falls back to user_says_ordered` | N21-D49 breaks. |
| `recovery_without_receipt and app_restarted give every action outcome_unknown and pass I05` | A recovery result fails the order rule. |
| `nativeContext builds a NativeTaskContext that parses, and returns null with no settings and no grant` | `configureTask` gets an invalid context. |
| `the frame turn_id equals the submission ID` | A resend carries another submission ID. |

**Verify.** The app gates.

**Commit.** `feat(agent): build contract-valid tool results from native outcomes and UI answers`

**Implements:** N21-D3, N21-D21, N21-D49.

## S1. Frames: the advertisement, the hello and the device filter

**Goal:** Keep the advertisement, build the resume with the hello, and stop render events for device tools (N21-D28, N21-D29).

**Files.** `src/lib/chat/stream/direct-frames.ts`, `direct-frames.test.ts`, `worker-frames.ts`, `worker-frames.test.ts`.

**Build.**

1. Add `advertised: boolean` to `SessionReadyFrame`. Set it to `raw.agent !== undefined`.
2. Give `buildDirectResumeFrame` a third parameter `hello: AgentHello | null`. Add `agent: hello` only when it is not null.
3. In `workerFrameToEvent`, return null for `tool_use_start` and `tool_use` when the name is a device tool. Derive the set from the contract role table (C:1046-1062). Do not list the names by hand.

**Tests first.**

| Test | Defect it catches |
|---|---|
| `parseSessionReady keeps advertised true when agent is present and false when absent` | The hello goes out without the advertisement and the Worker closes 1008. |
| `buildDirectResumeFrame with a hello parses as AgentResume` | The Worker refuses the hello. |
| `buildDirectResumeFrame without a hello is the v1 frame` | An existing chat breaks. |
| `a device tool_use_start gives no render_start` | A device call shows "Unsupported content type." |
| `a device tool_use gives no render event` | Same as above. |
| `a render tool still gives its events` | The filter drops normal cards. |

**Verify.** The app gates.

**Commit.** `feat(chat): keep the agent advertisement and build the resume with the agent hello`

**Implements:** N21-D28, N21-D29.

## S2. `DirectChatSession`: hello, link, receive-first and keep-alive

**Goal:** The session sends the hello, opens a link at the ready `resume_complete`, hands ready frames to the agent first, and keeps a held chat connected (N21-D28).

**Files.** `src/lib/chat/stream/DirectChatSession.ts`, create `src/lib/chat/stream/DirectChatSession.agent.test.ts`.

**Build.** Apply the table of the spec section "Changes in `DirectChatSession.ts`" row by row. Use `FakeSocket`, `fakeAuth` and `fakeLifecycle` from `src/lib/chat/stream/direct-test-kit.ts`. Use a fake `SessionAgent` in the test. Do not import `src/agent/client`.

**Tests first** (`DirectChatSession.agent.test.ts`).

| Test | Defect it catches |
|---|---|
| `connect awaits hello before it opens the socket` | The resume goes out before the hello exists. |
| `the resume carries agent only after session_ready.agent` | The Worker closes 1008 (constraint 15). |
| `a session with no agent sends the v1 resume` | Ordinary chat breaks. |
| `a session made before the agent exists reads the agent at its next connect` | A cold launch session stays without a hello. |
| `no link exists during resuming, so a replayed tool_use with agent never reaches receive` | Replay runs a step (constraint 7). |
| `the ready resume_complete opens a link and passes the raw frame to receive` | The agent never reconciles. |
| `a device tool_use during an open turn makes no render event and keeps the turn open` | A device call ends the user turn. |
| `a consumed buying error without turn_id leaves the open turn open` | A heartbeat error ends the chat turn (constraint 14). |
| `a chat error that the agent passes still ends the turn` | The tap swallows chat errors. |
| `a held chat reconnects after a close with no turn` | The task chat goes deaf after a drop. |
| `a held chat keeps trying past three failures at 5 s` | A Wi-Fi gap kills the task chat. |
| `failTurn after three retries keeps the reconnect of a held chat` | `endTurn` clears the task reconnect (judge fact 3). |
| `a held chat with a ready connection reconnects at foreground` | A half-open socket loses a call (gap 4). |
| `link.send returns false after the connection drops` | A result goes out on an older socket (gap 3). |
| `link.live is false for a replaced connection` | A heartbeat goes out on a dead link. |
| `with no turn and not held, a close does not reconnect` | Idle chats keep sockets open. |

**Verify.** The app gates. Every existing `DirectChatSession.*.test.ts` stays green.

**Commit.** `feat(chat): send the agent hello, route ready frames to the agent and keep a held chat connected`

**Implements:** N21-D28.

## S3. The agent binding and the registry rules

**Goal:** One agent per signed-in user in the session registry, with the factory injected (N21-D32).

**Files.** Create `src/lib/chat/agent-binding.ts` and `src/lib/chat/agent-binding.test.ts`. Edit `src/lib/chat-api.ts`.

**Build.**

1. Write `createAgentBinding` as in the spec section "Type sketch: `src/lib/chat/agent-binding.ts`".
2. In `chat-api.ts`, add `const agents = createAgentBinding<AgentClient>()` with a type-only import of `AgentClient` from `../agent/client`.
3. Export `setChatAgentFactory` and `bindChatAgent`. `bindChatAgent` binds only when `chatTransport.kind === 'direct'`.
4. Pass `agent: () => agents.current(userId)` to `DirectChatSession` in `makeSession` (`src/lib/chat-api.ts:117-135`).
5. Make `closeSession` return early when `agents.holds(userId, chatId)` is true.
6. Keep `closeAllSessions` as it is.
7. Add no runtime import of `src/agent/client`. Check it: `grep -n "agent/client" src/lib/chat-api.ts` shows only `import type`.

**Tests first** (`agent-binding.test.ts`).

| Test | Defect it catches |
|---|---|
| `bind creates one agent per user and returns the same one on a repeat` | Two clients for one user fight over the native browser. |
| `bind for another user stops the old agent with forget equal to leaving` | Sign-out keeps the rows (N21-D6). |
| `bind with a null user stops the agent and returns null` | A signed-out app keeps executing. |
| `bind with no factory returns null` | A test or a legacy build crashes. |
| `current returns null for another user` | A session of user A uses the agent of user B. |
| `holds delegates to the agent of that user only` | A chat of another user stays open. |
| `openChat passes the user of the agent` | The agent opens a session for the wrong user. |

**Verify.** The app gates.

**Commit.** `feat(chat): bind one agent per signed-in user in the session registry`

**Implements:** N21-D32.

## W1. The Worker rebind fix (kyaloonAI#43)

**Goal:** Rebind the live task of the resuming executor at each negotiated resume (N21-D2, N21-D50).

**Files.** kyaloonAI `src/direct/agent.ts`, `src/durable-objects/chat-direct.ts`, `tests/direct/agent.test.ts`, `tests/buying/start.test.ts`.

**Build.** Follow the spec section "The Worker fix".

1. Add `rebindOnResume(ctx, att, task, hooks)` to `src/direct/agent.ts`.
2. In `handleDirectResume` (`src/durable-objects/chat-direct.ts:219-263`), build `saved` before the task read.
3. Read the task once, call `rebindOnResume`, then read `currentTaskState` again for `resume_complete`.
4. Keep the whole sequence in the one synchronous segment. Add no `await`.
5. Do not change `src/buying/hooks.ts`.
6. Read the kyaloonAI `CLAUDE.md` before you start. Keep `BUYING_AGENT_ENABLED` at `"false"` in `wrangler.jsonc`.

**Tests first.**

| Test | Defect it catches |
|---|---|
| `a resume with no open device call rebinds the running task, and a heartbeat on it renews` (`agent.test.ts`) | Gap 1: the next call goes to a dead socket. |
| `resume_complete.task names the new connection` (`agent.test.ts`) | The phone reads a stale binding. |
| `another executor that negotiates rebinds nothing` (`agent.test.ts`) | A new install takes over a task (node 06 design line 509). |
| `a final task is not rebound, and NO_BUYING rebinds nothing` (`agent.test.ts`) | A closed task moves. |
| `a grant on socket 1, then started on socket 2 after a resume, is accepted, and a task_start replay names socket 2` (`start.test.ts`) | Gap 2: the Start strands for 10 minutes. |

**Then try the subtraction.** Delete the per-call rebind at `src/direct/agent.ts:98-99`. Run `pnpm test`. If every test passes, keep the deletion. If a test fails, restore the line and write why in the commit message.

**Verify.** The Worker gates.

**Commit.** `fix(buying): rebind the live task of the executor on each negotiated resume`

Write in the commit body: "A cloned install with the same executor ID (iCloud restore) now takes the binding at each resume, not only when a call is open."

**Implements:** N21-D2, N21-D50.

## H1. The scripted Worker

**Goal:** A dev-only local Worker that speaks the real contract frames, for the agent lab (N21-D43).

**Files.** Create `src/agent/client/testing/lab-worker.ts`, `src/agent/client/testing/lab-worker.test.ts`, `scripts/agent-lab/worker.mjs`. Edit the `scripts` block of `package.json`: add `"lab:worker": "node scripts/agent-lab/worker.mjs"`.

**Build.**

1. `lab-worker.ts` exports `createLabWorker(options)`. It wraps one `createFakeWorker` from K3 and runs the scenario of the spec section "The agent lab".
2. It takes text commands from the terminal: `task`, `step`, `step-drop-ack`, `status`.
3. It logs each frame in and out as one JSON line.
4. It imports no Node module. It loads in Node and in vitest.
5. `worker.mjs` bundles `lab-worker.ts` with the esbuild `build` API: `platform: 'node'`, `format: 'esm'`, `bundle: true`, `write: false`. It writes the bundle to `os.tmpdir()`, then imports it.
6. `worker.mjs` starts a `ws` `WebSocketServer` on port 8787 at path `/v1/chat/ws`. It accepts any token. It reads commands from stdin.
7. Take only `.spec` from `buildLabContext` (`src/agent/browser/lab.ts:17`). The task `contracts` use `AGENT_CONTRACT`, not `LAB_CONTRACT_HASH`.

**Tests first** (`lab-worker.test.ts`).

| Test | Defect it catches |
|---|---|
| `every frame of the scenario passes parseContract for its schema` | The lab proves nothing about the real Worker. |
| `the scenario grants a valid task_start and acks a valid started result accepted` | The lab Start path is broken. |
| `step-drop-ack drops the ack and the next resume redispatches the call with pending: true` | The kill check of P3 cannot run. |
| `a resend of the stored frame gets duplicate with the same digest` | The kill check cannot prove I13. |

**Verify.** The app gates, then this manual check:

```bash
npm run lab:worker
```

The script must print a listening line for `ws://localhost:8787/v1/chat/ws`. Stop it with Ctrl-C.

**Commit.** `feat(dev): add a scripted local Worker for the agent lab`

**Implements:** N21-D43.

## H2. The agent lab skeleton and the expo-sqlite port

**Goal:** A Debug-only lab route that connects a real `DirectChatSession` to the scripted Worker with no sign-in. The client goes in at P2 (N21-D42).

**Files.** Create `src/agent/client/expo-sql.ts`, `src/agent/lab/lab-auth.ts`, `src/agent/lab/lab-auth.test.ts`, `src/agent/lab/AgentLab.tsx`, `app/(dev)/agent-lab.tsx`.

**Build.**

1. `expoSqlPort(name)` opens the database once with `openDatabaseAsync`. It maps `run` to `runAsync` and `all` to `getAllAsync`. It returns `{ changes: result.changes }`.
2. `labAuth(now)` returns a `ChatAuth` whose `token` and `forceRefresh` give `{ kind: 'token', token: 'agent-lab', expiresAt: now() / 1000 + 3600 }`.
3. `AgentLab.tsx` exports `AGENT_LAB_TITLE = 'Kyaloon agent lab'` and the screen. It renders the title, one `AgentBrowserView` in the upper half (as `app/(dev)/browser-lab.tsx:116` does), and a log panel.
4. The screen builds one `DirectChatSession` with origin `http://localhost:8787`, `labAuth`, `createChatSocket`, `appLifecycle`, user `agent-lab-user`, and a fixed chat UUID. It calls `preconnect()`.
5. The screen has a "SQLite self-check" button. It runs `CREATE TABLE … STRICT, WITHOUT ROWID`, an `ON CONFLICT DO NOTHING` insert twice, and `SELECT sqlite_version()` on `kyaloon-agent-lab-check.db`. It shows the two `changes` values and the version.
6. Do not add the guard against a production agent in H2. P2 adds it, after P1 adds `agent` to the chat context.
7. `app/(dev)/agent-lab.tsx` returns `<Redirect href="/" />` when `!__DEV__`. Else it renders the default export of `require('../../src/agent/lab/AgentLab')`. Type the import with `typeof import('../../src/agent/lab/AgentLab')`. Do not use `as any`.

**Tests first** (`lab-auth.test.ts`).

| Test | Defect it catches |
|---|---|
| `labAuth gives a token that is valid for one hour` | The lab session fails before the handshake. |

**Verify.** The app gates, then the release bundle check below. Do not build the iOS app and do not use a simulator. The parent runs the simulator checks at P3: the `session_ready` and v1 `resume_complete` in the log panel (spec open question 5), and the "SQLite self-check" (`changes` 1 then 0, a version of 3.37 or later).

Run the release bundle check:

```bash
npx expo export --platform ios --output-dir /tmp/kyaloon-release-check
grep -rl "Kyaloon agent lab" /tmp/kyaloon-release-check
```

The `grep` must print nothing. If it prints a file, stop and report to the parent. Spec open question 4 then needs a build-time switch.

**Commit.** `feat(dev): add the agent lab route and the expo-sqlite port`

**Implements:** N21-D42.

---

## C1. The client core: receive, delivery, native mutex and send

**Goal:** The per-user client handles a live delivery end to end (N21-D15, N21-D17 to N21-D20, N21-D47).

**Files.** Create `src/agent/client/agentClient.ts` and `src/agent/client/agentClient.delivery.test.ts`. Edit `src/agent/client/index.ts`: export `createAgentClient` and `AgentDeps`.

**Build.** Follow the spec sections "Type sketch: `src/agent/client/agentClient.ts`", "receive and the claim rule" and "delivery".

1. `receive` is synchronous and never awaits.
2. `serial(key, work)` chains on the key. Its `catch` calls `halt`.
3. `native(work)` chains every native call on one promise.
4. `finish` awaits `storeFrame` before `send`. It returns early when the phase is not `running`.
5. `send` is the only code that sends a result frame.
6. Derive `BUYING_ONLY` from `BuyingErrorCode.options` and `ChatErrorCode.options`.

**Tests first** (`agentClient.delivery.test.ts`, with the test kit and fake links).

| Test | Defect it catches |
|---|---|
| `each neg-delivery case of negotiation.json gives its handling` | The client copies the matrix wrong (I14). |
| `a live delivery with no receipt claims, steps once, stores and sends one frame` | The base path is broken. |
| `the claim write comes before configureTask and step in the shared log` | A side effect before the receipt (constraint 2). |
| `the store write comes before the send in the shared log` | A send before the result is durable. |
| `a pending delivery with no receipt never steps and sends recovery_without_receipt` | Notion test (d). |
| `a second live delivery while the step runs waits and resends the stored frame` | `attach` runs a second step. |
| `a conflict with no stored frame records the conflict and sends unknown for the new input` | N21-D4. |
| `a conflict with a stored frame resends the stored frame and stores nothing new` | N21-D48. |
| `busy, invalid_reply and native_unresponsive each keep step at one call` | An automatic retry (constraint 9). |
| `a delivery for another executor, connection or hash is dropped with a log line` | A stale or foreign delivery runs. |
| `a recovery observe of key B waits for the step of key A` | Two native calls overlap and one gets `busy` (N21-D19). |
| `a step with an unknown target_id sends rejected invalid_call and makes no native call` | A guessed URL. |
| `a delivery for a settled row stores nothing, sends nothing and does not halt the client` | A redispatch for a settled row halts the client on a refused write (N21-D51). |

**Verify.** The app gates.

**Commit.** `feat(agent): run each device call once and send one stored result`

**Implements:** N21-D15, N21-D17, N21-D18, N21-D19, N21-D20, N21-D47, N21-D51.

## C2. Acks, errors and the ready-link reconcile

**Goal:** Settle rows on the ack and reconcile each unclosed row at each ready link (N21-D14, N21-D23, N21-D26).

**Files.** `src/agent/client/agentClient.ts`, create `agentClient.reconcile.test.ts` and `agentClient.ack.test.ts`.

**Tests first.**

| Test | Defect it catches |
|---|---|
| `an ack that names the stored submission settles the row` | The commit point is the send. |
| `an ack with another turn_id settles nothing` | A stale ack closes a newer frame. |
| `result_conflict and turn_conflict settle the row as that code` | Endless resends. |
| `tool_pending settles the row as unknown_call` | Endless resends for a call the Worker lost. |
| `executor_mismatch with a turn_id keeps the row owed, and the next ready link resends` | A result is lost before the Worker fix. |
| `a heartbeat error with no ID is consumed and ends no chat turn` | Constraint 14. |
| `a turn_end with a sent submission ID is consumed` | The duplicate `turn_end` reaches the chat path. |
| `a ready link sends each owed frame once, and a second resume_complete on the same link sends nothing` | A resend loop closes the socket 1009. |
| `a receipt-only browser_step row of a live task observes and sends app_restarted` (new process) | A restart strands the call until the 30-minute expiry. |
| `a receipt-only control row of a live task asks the UI again with recovered: true` | A restart strands a handoff. |
| `a receipt-only Start row of a live task sends cancelled` | A restart strands the Start for 10 minutes. |
| `a receipt-only row of a final task settles task_final and sends nothing` | A late unknown result after the task ended. |
| `a receipt-only row with a null task snapshot stays open` | The client guesses on a Worker fault. |
| `the reconcile of a key waits for the in-flight handler of that key and then sends its frame once` | The reconcile observes while a step runs. |
| `a contract mismatch resume_complete opens no ready link` | Results go to a mismatched Worker. |

**Verify.** The app gates.

**Commit.** `feat(agent): settle results on the ack and reconcile open calls on each ready link`

**Implements:** N21-D14, N21-D23, N21-D26.

## C3. The Start

**Goal:** `start`, `cancelStart`, the grant, the load and the Start recovery (N21-D24).

**Files.** `src/agent/client/agentClient.ts`, create `agentClient.start.test.ts`.

**Tests first.**

| Test | Defect it catches |
|---|---|
| `start sends a task_start that parses as TaskStartRequest with AGENT_CONTRACT` | The Worker refuses the Start. |
| `start without a ready link returns unavailable not_ready and sends nothing` | Constraint 16. |
| `a reconnect before the grant resends the same task_start text` | A second `request_id` for one tap. |
| `the grant claims the Start row before configureTask and loadUrl in the shared log` | A load before the receipt (node 06 design line 535). |
| `a granted Start loads once, stores started and resolves start with started` | The base path is broken. |
| `a loadUrl error after the receipt sends started with the unavailable page` | The Start stalls (synthesis 3). |
| `a grant error frame resolves start with refused and its code` | The Start card waits forever. |
| `cancel before the grant stores and sends one cancelled frame and gets an ack` | C3-1, the lost cancel. |
| `cancel before the grant, then a late grant, loads nothing` | A load after the user said no. |
| `a replayed grant during the load waits and then resends the stored frame` | A second load. |
| `a restart with a granted Start and no row sends cancelled` | A kill between `task_start` and the grant strands the Start. |
| `a final task_state settles pending starts cancelled` | The Start card waits on a dead task. |

**Verify.** The app gates.

**Commit.** `feat(agent): run the two-stage Start with a receipt before the load`

**Implements:** N21-D24.

## C4. Control tools, snapshots, holds, heartbeats, stop and halt

**Goal:** The UI port, the task snapshots, the keep-alive, the heartbeat, `lastStep`, stop and fail-stop (N21-D6, N21-D15, N21-D25, N21-D30, N21-D31, N21-D34, N21-D46).

**Files.** `src/agent/client/agentClient.ts`, create `agentClient.control.test.ts` and `agentClient.session.test.ts`.

**Tests first.**

| Test | Defect it catches |
|---|---|
| `a control call asks the port and sends the answer` | The base path is broken. |
| `a control call waits for attachUi when no port is attached` | A call fails before node 22 mounts. |
| `request_handoff resolved observes and sends a page` | The model gets no page after a handoff. |
| `a rejected ask stores and sends cancelled at once` | C3-3, the silent stall. |
| `a final task_state aborts the ask and stores nothing` | A late answer for a dead task. |
| `a task snapshot with a lower revision is ignored, an equal one replaces` | An old snapshot hides the rebind. |
| `holds covers a recovering chat until its first ready link, an owed frame, and a live task of this executor` | The keep-alive drops the task chat. |
| `holds is false for a live task of another executor` | A clone holds sockets for a task it does not run. |
| `a heartbeat goes every 60 s in the foreground for a live task, and one goes at each ready link` (fake timers) | The device wait lapses after 30 minutes. |
| `no heartbeat goes in the background` | Constraint C:3409. |
| `hello returns null when the ledger fails to open or is too new` | A broken ledger takes device calls. |
| `stop with forget deletes the rows, and a step that ends after stop writes and sends nothing` | Sign-out leaves work running (N21-D6). |
| `a LedgerRefused halts the client: no native call and no send follow` | Fail-stop breaks (N21-D15). |
| `an SQL error inside a handler halts the client` | A swallowed storage error. |
| `a halted client returns a null hello and holds nothing, and still consumes buying errors` | A halted client ends chat turns or keeps sockets. |
| `lastStep shows the status line and the per-action statuses of the latest stored step result` | The step feed has no data (synthesis 7). |

**Verify.** The app gates.

**Commit.** `feat(agent): answer control tools through the UI port, keep task chats alive and halt on a storage fault`

**Implements:** N21-D6, N21-D15, N21-D25, N21-D30, N21-D31, N21-D34, N21-D46.

## C5. The real session and the boundary

**Goal:** The client works through a real `DirectChatSession`, and the import rules hold (N21-D28, N21-D36).

**Files.** Create `src/agent/client/agentClient.socket.test.ts` and `src/agent/client/boundary.test.ts`.

**Tests first.**

| Test | Defect it catches |
|---|---|
| `with session_ready.agent, a real DirectChatSession sends the hello of the client in the resume` | Frame predicate 3 fails. |
| `a device call outside any turn runs and gets an ack through a real DirectChatSession and FakeSocket` | The session drops turn-less frames. |
| `a renewal replaces the socket, and the result goes out only on the new connection` | Gap 3 (a stale socket). |
| `boundary: no file outside src/agent/client imports a file inside it other than index.ts` | Pass-through imports grow. |
| `boundary: only files under app/ and src/agent/lab/ import production.ts or expo-sql.ts` | A test or `chat-api.ts` loads native modules. |
| `boundary: only tests, the lab worker and scripts/agent-lab import src/agent/client/testing/` | Test code ships in the app. |
| `boundary: index.ts imports no native module, expo-sqlite or production.ts` | A test of the client fails to load. |

The boundary test reads files with `import.meta.glob(..., { query: '?raw' })` and checks import specifiers with a regular expression.

**Verify.** The app gates.

**Commit.** `test(agent): run the client through a real DirectChatSession and enforce the module boundary`

**Implements:** N21-D28, N21-D36.

## C6. The world, the properties and the kill test

**Goal:** fast-check drives random scripts. The kill test covers each SQL write (N21-D40, N21-D41).

**Files.** Create `src/agent/client/testing/world.ts`, `agentClient.property.test.ts`, `agentClient.kill.test.ts`.

**Build.**

1. `createWorld({ seed })` opens a temp file with `mkdtempSync(join(tmpdir(), 'agent-world-'))`. It runs one client per process on one `nodeSqlPort` per process.
2. Each process gets fake links that implement `AgentLink` and forward frames to one `createFakeWorker`.
3. `kill { afterWrites }` calls `killAfterWrites` on the port of the current process and `kill` on the fake native. At the kill it closes the links of that process. It then starts a new process with a new client on the same file.
4. `run(commands)` applies each command and awaits quiescence: no pending microtask and no pending queue.
5. Write the command arbitrary `arbScript({ calls })` with fast-check. Use `test.prop` from `@fast-check/vitest`.
6. Check P1 to P5 of the spec after each script.
7. Read `process.env.FC_SEED`. When it is set, pass it as the `seed` option of each property. The parent uses it for the second gate run.

**Tests first.**

| Test | Defect it catches |
|---|---|
| `P1 to P5 hold for scripts of exactly 100 issue commands and up to 200 fault commands` (numRuns 25, timeout 120 s) | Notion test (a) at scale. |
| `P1 to P5 hold for scripts of up to 12 calls` (numRuns 300) | A short interleaving bug that shrinks well. |
| `for each k in 0..N, a kill after write k, a reopen and a heal keep P1 to P5` | A write order that loses a receipt or sends twice. |

**Verify.** The app gates. Then run the property file once more with `FC_SEED=20261015`.

**Commit.** `test(agent): check the exactly-once properties over random scripts and a kill at each write`

**Implements:** N21-D40, N21-D41.

## C7. The Notion tests

**Goal:** The three Notion tests and frame test (d), on the real client, the real ledger and the fake native layer.

**Files.** Create `src/agent/client/agentClient.notion.test.ts`.

**Tests first.**

| Test | Defect it catches |
|---|---|
| `100 random browser_step calls through the fake native layer: each tool_use_id gets exactly one acked result, and step runs at most once per call` | Notion test 1. |
| `a kill between the frame store and the ack: on relaunch the stored result goes out once with the same digest and step does not run again` | Notion test 2. |
| `a take-over after action 2 of 4 returns ok, ok, refused_user_control, refused_user_control and a withheld page` | Notion test 3. |
| `a pending redispatch with no receipt never steps, observes and reports outcome_unknown recovery_without_receipt` | Frame predicate 2d. |

**Verify.** The app gates.

**Commit.** `test(agent): add the node 21 Notion tests`

**Implements:** N21-D5, N21-D17, N21-D40.

---

## P1. Production wiring

**Goal:** The app binds the client for a signed-in user on the direct transport, and mounts the browser view (N21-D32, N21-D33, N21-D44).

**Files.** Create `src/agent/client/production.ts`. Edit `app/_layout.tsx`, `src/components/chat/ChatProvider.tsx`.

**Build.**

1. Write `createProductionAgent` and `AgentBrowserHost` as in the spec section "Type sketch: production composition".
2. In `app/_layout.tsx`, call `setChatAgentFactory(createProductionAgent)` at module scope. Mount `<AgentBrowserHost />` inside `ChatProvider`, before `Stack`.
3. `AgentBrowserHost` renders nothing when `useChatContext().agent` is null.
4. In `ChatProvider.tsx`, apply call site 2 of the spec. Add `agent: AgentControls | null` to `ChatContextType` (`:55-73`) and to the context value.
5. Keep every other line of the auth effect.

**Tests first.** None in vitest: these files load native modules. The boundary test of C5 covers the imports.

**Verify.** The app gates and the release bundle check of H2. Do not build the iOS app. The parent runs the simulator checks at P3.

**Commit.** `feat(agent): bind the agent client for the signed-in user and mount the agent browser`

**Implements:** N21-D32, N21-D33, N21-D44.

## P2. The agent lab with the real client

**Goal:** Put the real client into the lab and finish the guard (N21-D42).

**Files.** Edit `src/agent/lab/AgentLab.tsx`.

**Build.**

1. Build the client with `createAgentClient` and `expoSqlPort('kyaloon-agent-lab.db')`.
2. Wrap `createAgentBrowser(AgentBrowserModule)` in a logging decorator. It writes each native call with its `tool_use_id` to the log panel.
3. Pass `agent: () => client` to the lab `DirectChatSession`.
4. Attach a lab UI port that answers each control call with a button.
5. Show the open and settled ledger rows of `agent-lab-user`.
6. Add the guard: the lab refuses to start while `useChatContext().agent` is not null.
7. Add a "Reset lab data" button. It calls `stop({ forget: true })` and makes a new client.

**Verify.** The app gates, then P3.

**Commit.** `feat(dev): run the real agent client in the agent lab`

**Implements:** N21-D42.

## P3. The simulator run and the alpha switch

**Owner:** the parent session, not owner P. Owner P writes only the two doc edits below.

**Goal:** The real-artifact check of frame predicate 5, and the alpha switch (N21-D45).

**Files.** Edit `.env.example` (the comment above `EXPO_PUBLIC_CHAT_API_URL`). Edit `CLAUDE.md` (one line about the agent lab under "Commands").

**Run.**

1. Start the scripted Worker: `npm run lab:worker`.
2. Build and run: `npx expo run:ios`.
3. Sign out. Open the lab: `xcrun simctl openurl booted kyaloon://agent-lab`.
4. Type `task` in the Worker terminal. Tap Start in the lab.
5. Check: the Worker logs a valid `started` result and `accepted`.
6. Type `step` in the Worker terminal.
7. Check: the lab log shows one native `step` on `https://example.com/`.
8. Check: the ledger panel shows the row settled `accepted`.
9. Type `step-drop-ack` in the Worker terminal. Wait for the stored row in the ledger panel.
10. Kill the app: `xcrun simctl terminate booted com.kyaloon.chat`.
11. Launch the app again and open the lab.
12. Check: the Worker logs one resend with the same submission ID and digest, and the answer `duplicate` or `accepted`.
13. Check: the lab log of the new process shows no native `step` for that `tool_use_id`.
14. Run the release bundle check of H2 again.
15. Save the Worker log and the screenshots under `.audit/node-21-sim/`.

**The alpha switch.** No repo file holds the Worker origin. Give the owner this command to run:

```bash
eas env:create --environment preview --name EXPO_PUBLIC_CHAT_API_URL --value <staging Worker origin> --visibility plaintext
```

The value is public (`CLAUDE.md`, "Env and secrets"). Do not run the command yourself. It changes the EAS account.

**Commit.** `docs: describe the agent lab and the direct transport for alpha builds`

**Implements:** N21-D42, N21-D45.

---

## Done predicate

Each item is falsifiable. The parent records VERIFIED, NOT VERIFIED or INCONCLUSIVE for each item, with the proof.

| # | Predicate | Proof |
|---|---|---|
| 1 | At the PR head of kyaloon-app, `npm run typecheck`, `npm test` and `npm run lint:comments:ts -- --all` pass. | The parent runs the three commands. |
| 2a | 100 random device calls through the fake native layer: each `tool_use_id` gets exactly one acked `tool_result`, and native `step` runs at most once per call. | C7 test 1 and the C6 properties P1 and P4. |
| 2b | A kill between the frame store and the ack: on relaunch the stored result goes out once with the same digest, and `step` does not run again. | C7 test 2 and the C6 kill test. |
| 2c | A take-over after action 2 of 4 gives `ok, ok` and then `refused_user_control/user_control` for actions 3 and 4. | C7 test 3. |
| 2d | A pending redispatch with no receipt never executes. It observes and reports `outcome_unknown/recovery_without_receipt`. | C7 test 4. |
| 3 | With the direct socket on and `session_ready.agent` present, the app sends the hello in the resume, runs device calls outside a turn, and sends a heartbeat every 60 s while a task runs and the app is in the foreground. | S2 tests, C5 tests 1 and 2, the C4 heartbeat test. |
| 4 | Every result that the phone sends passes `BuyingToolResultFrame` and `validateToolResultForCall` before the send. | R1 tests, and P4 of C6 (zero `rejected` answers). |
| 5 | The receipt comes before every side effect, and the stored frame before every send. | P3 of C6 and the C1 order tests. |
| 6 | The SQLite schema is version 1, frozen, and the ledger refuses a second frame for one key. | L1 tests. |
| 7 | Real artifact: in the iOS simulator, the agent lab runs a real `browser_step` through the real `AgentBrowser` on `https://example.com/`, writes the expo-sqlite row and receives the ack. A kill and relaunch resends the stored result once and runs no second step. | P3 steps 4 to 13, with the saved log and screenshots. |
| 8 | The agent lab is not in a release bundle. | The `grep` of H2 and P3 prints nothing. |
| 9 | The Worker fix: kyaloonAI `pnpm typecheck`, `pnpm test` and `pnpm contracts:check` pass on `abhay/node-14-browser-tools` with W1. | The parent runs the three commands. |
| 10 | Notion "Done when: S3 passes". | INCONCLUSIVE unless the owner deploys kyaloonAI#43 to staging with `BUYING_AGENT_ENABLED` on and a real model. Node 28 owns S3. |
