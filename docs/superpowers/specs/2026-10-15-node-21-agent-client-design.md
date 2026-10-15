# Node 21 · Phone agent client (socket, call ledger, executor): design

**Date:** 2026-10-15
**Branch:** `abhay/node-21-agent-client`, cut from `origin/main` at `fdb9f79`.
**Repos:** kyaloon-app (the main design) and kyaloonAI (the rebind fix on PR #43, branch `abhay/node-14-browser-tools` at `bf0305a`).
**Inputs:** the node 21 Notion page, the design arena, the review verdict and the decision log in `docs/superpowers/trails/2026-10-15-node-21/`, and the context document `docs/superpowers/specs/2026-10-15-node-21-agent-client-context.md`.
**Plan:** `docs/superpowers/plans/2026-10-15-node-21-agent-client.md`.

Citation rules. A plain path is in the app worktree. A path that starts with `W:` is in the Worker worktree `kyaloonAI/.worktrees/abhay/node-14-browser-tools`. `C:N` is line N of `src/agent/contracts/agent-contracts.ts`. `DCS:N` is line N of `src/lib/chat/stream/DirectChatSession.ts`. This document checks each citation against the two worktrees. Where the arena files and the code disagree, this document follows the code.

## Status and scope

**In scope.**

1. The call ledger in expo-sqlite, with the executor ID in the same file.
2. The agent client: one instance per signed-in user. It receives device calls, runs them once, stores one result, sends it, and settles it on the ack.
3. The Start protocol: `task_start`, the grant, `configureTask`, `loadUrl`, and the `started` or `cancelled` result.
4. The results of `confirm_listing`, `request_handoff` and `stop_at_payment`, through a port that node 22 implements.
5. The changes to `DirectChatSession` and the session registry: the hello, the task frame path, the non-turn send, and the keep-alive of a task chat.
6. The heartbeat.
7. The production mount of `AgentBrowserView`.
8. A Debug-only agent lab and a scripted local Worker for the real-artifact check.
9. The Worker fix for the rebind gaps 1 and 2 on kyaloonAI#43.

**Moved to other nodes.**

| Node | Work that leaves node 21 |
|---|---|
| 10 | `abort`, `cancel_step`, the Stop button. |
| 22 | The Start card, the approval card, the handoff sheet, the review card, the step feed, and the display of frames of the driving run. |
| 23 | `payment_started` and order capture. |
| 28 | The S3 and S4 staging runs. |

**Stays out.** No code comments. No edit of `src/agent/contracts/`. No contract release. No `takeover_ms`.

## Decisions

The section "Owner decisions" lists the decisions that the owner can change. Each other decision follows from the code or from the synthesis.

| ID | Decision | Source |
|---|---|---|
| N21-D1 | Node 21 owns the protocol of every device tool and of the Start. Node 22 owns only the UI. | Owner default D1 |
| N21-D2 | kyaloonAI#43 rebinds the live task of the resuming executor at every negotiated resume. No phone detection of gap 1. | Owner default D2 |
| N21-D3 | `invalid_reply` and `native_unresponsive` give every action `outcome_unknown` at once. `busy` and `no_view` give `not_run/not_sent` at index 0 and `not_run/after_failure` after it. No native retry. | Owner default D3 |
| N21-D4 | A known call ID with a different input never runs. The phone records the conflict and answers every action unknown for the new input. N21-D48 refines this for a row with a stored frame. | Owner default D4 |
| N21-D5 | `observe_unknown` for `browser_step` observes and sends every action `outcome_unknown`. For a control tool, it asks the UI port again. | Owner default D5 |
| N21-D6 | Sign-out stops the client, closes the task sockets, and deletes the executor ID and the rows of the user. | Owner default D6 |
| N21-D7 | `takeover_ms` stays unset. `payment_started`, `abort`, `cancel_step` and Stop stay out. | Owner default D7 |
| N21-D8 | expo-sqlite is the only storage. Tests inject storage and the native browser through ports. | Owner default D8 |
| N21-D9 | No code comments. No edit of `src/agent/contracts/`. Strict TypeScript with no `as any` and no `@ts-ignore`. | Owner default D9 |
| N21-D10 | Candidate 3 is the base. The agent rides the existing per-chat `DirectChatSession`. No second socket. | Judge, synthesis |
| N21-D11 | Schema version 1 has two tables in `kyaloon-agent.db`, as in section "The ledger schema". | Base, synthesis 1 and 2, this document |
| N21-D12 | The ledger row is the state machine. Each transition is one SQL statement with its guard in the `WHERE` clause. No in-memory copy of a row exists. | Base |
| N21-D13 | `storeFrame` is an insert-if-absent upsert. It writes the receipt and the frame. It refuses a changed task, a changed input and a second frame. | Synthesis 1, C1 graft 2 |
| N21-D14 | The prune deletes only settled rows. A receipt-only row of a final task settles as `task_final`, so the prune can delete it later. | Synthesis 2, this document |
| N21-D15 | Any error that leaves a handler halts the client until the next launch. No native call and no send follow in that process. | Synthesis 3, C1 graft |
| N21-D16 | The executor ID lives in the same SQLite file. Call rows reference it with `ON DELETE CASCADE`. | Base |
| N21-D17 | One function sends result frames. It reads the stored frame text, and it sends each submission at most once per link. | Base |
| N21-D18 | One FIFO queue per call key is the concurrency control for the ledger logic. It gives the `attach` row, so `same_process` is false whenever a handler runs. | Base |
| N21-D19 | One native mutex covers `configureTask`, `observe`, `step` and `loadUrl` across all call keys. | Synthesis 6 |
| N21-D20 | The client calls `configureTask` before each native call. It keeps no copy of native state. | Base |
| N21-D21 | `buildResultFrame` is the only producer of result frames. It runs `validateToolResultForCall` and falls back down a ladder. | Base |
| N21-D22 | `ControlAnswer` derives its value types from the contract result types. | Synthesis 5 |
| N21-D23 | Each ready link reconciles every unclosed row of its chat, by the reconcile table. | Synthesis graft from C2 |
| N21-D24 | The Start writes its receipt at the grant, before `loadUrl`. A cancel before the grant and a Start recovery store and send `cancelled`. A native error after the receipt sends `started` with the unavailable page. | Base, synthesis 1 and 3 |
| N21-D25 | A rejected UI ask stores and sends `cancelled` at once. A final task aborts the ask and stores nothing. | Synthesis 3 |
| N21-D26 | Only an answer that names the stored submission settles a row. | Base |
| N21-D27 | `SessionAgent`, `AgentLink` and `AgentClaim` live in `ChatTransportSession.ts`. The session never imports `src/agent/client`. | Base |
| N21-D28 | `DirectChatSession` sends the hello, opens a link at the ready `resume_complete`, hands each ready frame to the agent first, and stays connected while the agent holds the chat. | Base |
| N21-D29 | `workerFrameToEvent` returns no render event for a device tool name. | Base |
| N21-D30 | The agent owns the heartbeat timer. | Base, C2 rejection |
| N21-D31 | `holds(chat)` reads in-memory sets. Only the ledger wrapper writes the owed set, in the same method as the SQL write that changes it. | Synthesis 8 |
| N21-D32 | A pure helper `agent-binding.ts` owns the current agent. `chat-api.ts` gets the agent factory by injection from `app/_layout.tsx`. | Synthesis 4 |
| N21-D33 | `ChatProvider` binds the agent at the first auth observation and at each account change. | Base, judge fact 5 |
| N21-D34 | `AgentControls` has `start`, `cancelStart`, `task`, `lastStep`, `subscribe` and `attachUi`. | Base, synthesis 7 |
| N21-D35 | Idle run events (base unit 9) leave node 21. | Synthesis 7 |
| N21-D36 | `src/agent/client/index.ts` exports only code that loads in vitest. Only files under `app/` and `src/agent/lab/` import `production.ts` or `expo-sql.ts`. A boundary test enforces both rules. | Synthesis 4, judge |
| N21-D37 | `AGENT_CONTRACT` reads the hash from `contracts.lock.json`. | Base |
| N21-D38 | Tests run the real SQL on `node:sqlite` through the `SqlPort`. No separate fake ledger exists. `@types/node` becomes an explicit dev dependency. | Base, parent |
| N21-D39 | `fast-check` 4.10.2 and `@fast-check/vitest` 0.5.0 become dev dependencies. | Owner default D8, parent |
| N21-D40 | The property tests use the C1 command language and the properties P1 to P5, over one shared ordered log. | Synthesis graft from C1 |
| N21-D41 | A kill-at-every-write test covers each SQL write of one call. | Synthesis graft from C2 |
| N21-D42 | A Debug-only agent lab runs the real client, the real expo-sqlite ledger, the real `AgentBrowser` and a real `DirectChatSession` with no sign-in. It never ships in a release bundle. | Parent |
| N21-D43 | A dev-only Node script runs the pure fake Worker of the test kit behind a WebSocket server. `ws` 8.22.0 becomes an exact dev dependency. | Parent, this document |
| N21-D44 | `AgentBrowserHost` mounts one `AgentBrowserView` behind the navigator while an agent exists. | Base, this document |
| N21-D45 | Alpha builds turn on the direct transport through the EAS `preview` environment. No repo file holds the value. | Base, CLAUDE.md |
| N21-D46 | A task snapshot replaces the stored one when its revision is equal or higher. A final snapshot aborts the asks and the pending Starts of its task. | Base, this document |
| N21-D47 | A delivery that names another executor, another connection or another contract hash goes nowhere. The client drops it and writes a log line. | Base |
| N21-D48 | A conflict on a row with a stored frame keeps the one stored frame. The phone sends no second result text for one key. | This document |
| N21-D49 | `stop_at_payment` with `confirmation_seen` falls back to `user_says_ordered` when the page proof fails, then to `cancelled`. | This document |
| N21-D50 | The Worker fix is one function, `rebindOnResume`, called before `handleDirectResume` reads the task snapshot. | Synthesis, C1 and C3 |
| N21-D51 | A delivery for a settled row does nothing but write a log line. It never stores, never sends, and never halts the client. | Parent review |
| N21-D52 | `hello()` resolves within `HELLO_TIMEOUT_MS` (2000 ms). When the ledger is not open by then, it returns null. | Reconciliation item 9 |

## Problem

Node 21 turns one device tool call into exactly one acknowledged `tool_result`. The rule must hold across socket drops, token renewals, Worker redispatches, app background, user take-over and app kills.

Four facts in the code make the shape non-obvious.

1. The only socket is the per-chat `DirectChatSession`. It knows only client turns. It drops every live frame outside a turn (DCS:386-388). It keeps replay only with a turn (DCS:342). It does not reconnect an idle socket (DCS:474, DCS:548, DCS:622). It sends a v1 resume with no hello (DCS:320). It refuses a second frame while a turn is open (DCS:165). Every frame that node 21 needs arrives outside a client turn (context constraint 10).
2. Sessions are per chat (`src/lib/chat-api.ts:100-104`). The executor and the task are per user. The UI closes the session of the active chat when the user ends it (`src/components/chat/ChatProvider.tsx:487`). After a kill, no code opens a session for the task chat.
3. The auth effect returns early at the first observation (`src/components/chat/ChatProvider.tsx:173-176`). Code that runs only after `closeAllSessions` (`:180`) misses the cold launch, which is the most common relaunch.
4. The contract already holds every pure decision: `decideDeliveryHandling` (C:3832-3841), `decideSubmission` (C:3778) and `validateToolResultForCall` (C:3354). What is missing is durable state, the I/O order around the native calls, and a path through the socket.

The design honors the 30 constraints of the context document, section 7.

## Usage (caller's view)

### README for `src/agent/client`

```text
src/agent/client is the phone agent client.

One AgentClient serves one signed-in user, from sign-in to sign-out.
chat-api creates it through an injected factory and gives it to each DirectChatSession of that user.
The session sends the agent hello, hands frames to the agent, and stays connected while the agent holds the chat.
The agent runs device calls through AgentBrowser, keeps the call ledger in SQLite, and sends one result per call.

Node 22 gets AgentControls from the chat context:
  start(request)              the user taps Start on the Start card
  cancelStart(chat, call)     the user taps Cancel on the Start card
  task(chat)                  the latest TaskState of a chat
  lastStep(chat)              the status line and per-action statuses of the latest browser_step result
  subscribe(listener)         for useSyncExternalStore
  attachUi(port)              node 22 answers confirm_listing, request_handoff and stop_at_payment

Import from src/agent/client/index.ts. Only files under app/ and src/agent/lab/ import production.ts or expo-sql.ts.
A boundary test fails on any other import from outside the folder.
```

### Call site 1: the root layout (`app/_layout.tsx`)

```tsx
import { createProductionAgent, AgentBrowserHost } from '../src/agent/client/production'
import { setChatAgentFactory } from '../src/lib/chat-api'

setChatAgentFactory(createProductionAgent)

export default function RootLayout() {
  return (
    <AuthProvider>
      <ChatProvider>
        <AgentBrowserHost />
        <Stack screenOptions={{ headerShown: false }} />
      </ChatProvider>
    </AuthProvider>
  )
}
```

The factory goes in by injection, as `setChatAuthFailedHandler` does (`src/lib/chat-api.ts:15-19`). So `chat-api.ts` never imports a native module of the agent (synthesis 4).

### Call site 2: the auth effect (`src/components/chat/ChatProvider.tsx:170-191`)

```tsx
const [agent, setAgent] = useState<AgentControls | null>(null)

useEffect(() => {
  if (authLoading) return
  const nextId = chatInitKey(user?.id)
  if (seenAuthId.current === undefined) {
    seenAuthId.current = nextId
    setAgent(bindChatAgent(nextId, false))
    return
  }
  if (seenAuthId.current === nextId) return
  const previousId = seenAuthId.current
  seenAuthId.current = nextId
  chatApi.closeAllSessions()
  const leaving = leavesSignedInAccount(previousId, nextId)
  setAgent(bindChatAgent(nextId, leaving))
}, [user?.id, authLoading])
```

The other lines of the effect stay. `closeAllSessions` runs first on a change, so the task sockets close before the agent stops (N21-D6). `agent` joins the context value.

### Call site 3: node 22 Start card

```tsx
function StartCard({ chatId, toolUseId }: { chatId: string; toolUseId: string }) {
  const { agent } = useChatContext()
  const task = useSyncExternalStore(agent?.subscribe ?? noSubscribe, () => agent?.task(chatId) ?? null)
  if (!agent || task?.pending?.tool_use_id !== toolUseId) return <StartCardWaiting />
  const onStart = async (targetId: string, settings: TaskSettings) => {
    const outcome = await agent.start({ chatId, toolUseId, targetId, settings })
    if (outcome.kind === 'refused') showStartError(outcome.code)
  }
  return <StartCardView spec={task.spec} onStart={onStart} onCancel={() => agent.cancelStart(chatId, toolUseId)} />
}
```

### Call site 4: node 22 control port

```tsx
useEffect(() => agent?.attachUi({
  answer: (request, signal) => sheets.ask(request, signal),
}), [agent, sheets])
```

`sheets.ask` resolves to an answer of the same tool, for example `{ tool: 'request_handoff', outcome: 'resolved', user_ms }`. It rejects when `signal` aborts. A rejection becomes `cancelled` (N21-D25).

### Call site 5: the session (internal)

```ts
if (conn.link && conn.agent?.receive(conn.link, frame) === 'consumed') return
```

### Call site 6: a test

```ts
const world = await createWorld({ seed })
await world.run([{ kind: 'issue', call: step4 }, { kind: 'touch', afterAction: 2 }, { kind: 'reply' }, { kind: 'heal' }])
expect(world.worker.results(step4.id)[0]?.results.map(r => r.status)).toEqual(['ok', 'ok', 'refused_user_control', 'refused_user_control'])
expect(world.native.steps(step4.id)).toBe(1)
```

## Shape

### Load-bearing decisions

1. **The agent rides the chat session** (N21-D10). The session learns three things. It sends the hello. It hands every frame of a ready connection to the agent first. It stays connected while the agent holds the chat. Per minimize-reader-load and constraint 19.
2. **The ledger row is the state machine** (N21-D12). Each transition is one guarded SQL statement. A repeat changes zero rows. Per make-operations-idempotent.
3. **One SQL implementation, tested on the real SQL** (N21-D38). The ledger talks to a two-method `SqlPort`. Production uses expo-sqlite. Vitest uses `node:sqlite`. The schema, the `CHECK` constraints and the guards run in every test.
4. **Every send reads the stored frame text** (N21-D17). The client writes the result once and never sends an in-memory result object.
5. **One queue per call key and one native mutex** (N21-D18, N21-D19). The key queue gives `attach`. The mutex stops a recovery observe from colliding with a step of another key.
6. **The phone runs the Worker admission check** (N21-D21). `buildResultFrame` runs `validateToolResultForCall` (C:3354), the same function that `W:src/direct/results.ts:118` runs.
7. **Fail-stop** (N21-D15). A storage error or a refused write stops all native calls and sends in that process. The next launch reads the disk.
8. **One `AgentClient` per signed-in user** (N21-D6). Sign-out stops the instance and deletes its rows. No per-call user check exists inside the instance.

### The ledger schema (version 1)

One file, `kyaloon-agent.db`. `PRAGMA user_version` is the schema version. The DDL below is frozen. A later version adds a migration and never edits this text.

```ts
export const SCHEMA_VERSION = 1

export const MIGRATION_1: readonly string[] = [
  `CREATE TABLE agent_executor (
     user_id TEXT PRIMARY KEY NOT NULL,
     executor_id TEXT NOT NULL UNIQUE,
     created_at INTEGER NOT NULL
   ) STRICT`,
  `CREATE TABLE agent_call (
     user_id TEXT NOT NULL REFERENCES agent_executor (user_id) ON DELETE CASCADE,
     chat_id TEXT NOT NULL,
     tool_use_id TEXT NOT NULL,
     task_id TEXT NOT NULL,
     call_json TEXT NOT NULL,
     received_at INTEGER NOT NULL,
     frame_json TEXT,
     submission_id TEXT,
     settled TEXT,
     settled_at INTEGER,
     conflict_json TEXT,
     PRIMARY KEY (user_id, chat_id, tool_use_id),
     CHECK ((frame_json IS NULL) = (submission_id IS NULL)),
     CHECK ((settled IS NULL) = (settled_at IS NULL)),
     CHECK (settled IS NULL OR (settled = 'task_final') = (frame_json IS NULL))
   ) STRICT, WITHOUT ROWID`,
]
```

| Column | Meaning | Written |
|---|---|---|
| `user_id, chat_id, tool_use_id` | The key of constraint 1. `tool_use_id` is unique per chat only (`W:src/llm/ids.ts:2-4`). | At the receipt |
| `task_id` | The task of the call. The reconcile reads it to find the task status, and the result builder reads it for the frame. | At the receipt |
| `call_json` | `canonicalJson({ name, input })` of the delivered call (C:381). A Start row holds `{ name: 'start_purchase_task', input: {} }`. | At the receipt |
| `received_at` | The receipt time. The row existing is the receipt. | At the receipt |
| `frame_json` | The whole `BuyingToolResultFrame` text, exactly as the client sends it. | Once, before the first send |
| `submission_id` | The frame `turn_id`. A `CHECK` ties it to `frame_json`. The ack guard reads it. | With `frame_json` |
| `settled, settled_at` | The final answer for the stored frame, or `task_final` for a receipt-only row of a final task. | Once |
| `conflict_json` | The first other call seen under this key (N21-D4). | Once |

Node 06 design section 10.2 lists more fields (`W:docs/superpowers/specs/2026-10-04-node-06-shared-contracts-design.md:593`). The design keeps only the facts that the delivery matrix, the reconcile and the builder read. The executor ID is the executor row. The contract hash is a constant of the build. The call digest is `call_json`. The ack is `settled`.

The DDL holds no list of settlement values, because the contract owns them (reconciliation item 28). The ledger parses each `settled` value at the boundary and throws `LedgerCorrupt` on an unknown one.

### The ledger statements

Every transition is one statement. The guard makes a repeat a no-op or a refusal.

| Transition | Statement | Zero rows changed means |
|---|---|---|
| Open | `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = FULL`, `PRAGMA secure_delete = ON`, then migrate inside `BEGIN` and `COMMIT` with `PRAGMA user_version = 1`, and `ROLLBACK` when a statement fails | not applicable |
| Bind | `DELETE FROM agent_executor WHERE user_id <> ?` | No other user. The cascade deletes the calls of another user. |
| Prune | `DELETE FROM agent_call WHERE user_id = ? AND (settled_at < ? OR (settled IS NULL AND received_at < ?))` (7 days, C:3414, reconciliation item 21) | Nothing old |
| Executor | `INSERT INTO agent_executor (user_id, executor_id, created_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO NOTHING`, then a `SELECT` | The ID exists. Read it. |
| Claim | `INSERT INTO agent_call (user_id, chat_id, tool_use_id, task_id, call_json, received_at) VALUES (...) ON CONFLICT DO NOTHING` | A receipt exists. Read it. |
| Store | the upsert below | Refused. The client halts (N21-D15). |
| Settle | `UPDATE agent_call SET settled = ?, settled_at = ? WHERE <key> AND submission_id = ? AND settled IS NULL` | A stale or repeated answer |
| Close final | `UPDATE agent_call SET settled = 'task_final', settled_at = ? WHERE <key> AND frame_json IS NULL AND settled IS NULL` | A frame or a settlement exists |
| Conflict | `UPDATE agent_call SET conflict_json = ? WHERE <key> AND conflict_json IS NULL AND call_json <> ?` | Recorded before, or no conflict |
| Forget | `DELETE FROM agent_executor WHERE user_id = ?`, then `PRAGMA wal_checkpoint(TRUNCATE)` | The cascade deletes the calls |

The store upsert (N21-D13):

```sql
INSERT INTO agent_call (user_id, chat_id, tool_use_id, task_id, call_json, received_at, frame_json, submission_id)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (user_id, chat_id, tool_use_id) DO UPDATE SET
  frame_json = excluded.frame_json,
  submission_id = excluded.submission_id
WHERE agent_call.frame_json IS NULL
  AND agent_call.settled IS NULL
  AND agent_call.task_id = excluded.task_id
  AND (agent_call.call_json = excluded.call_json OR agent_call.conflict_json = excluded.call_json)
```

With no row, the insert writes the receipt and the frame in one statement. A Start cancel before the grant takes this path (synthesis 1). With a receipt row, the update writes the frame. The `WHERE` clause refuses a second frame, a settled row, another task and an input that is neither the receipt input nor the recorded conflict input. A refusal changes zero rows. The wrapper then throws `LedgerRefused`, and the client halts.

The ledger needs no transaction API. Each statement is atomic in SQLite. `synchronous = FULL` makes each commit durable before the next await returns. A `user_version` above 1 makes `openUserLedger` throw `LedgerTooNew`. The agent then returns no hello, and ordinary chat continues.

Access patterns:

| Access | Path |
|---|---|
| A delivery arrives | Primary key lookup, then the claim insert |
| A step ends | One store upsert by primary key |
| An ack arrives | One guarded update by primary key and `submission_id` |
| A link becomes ready | The primary key prefix `(user_id, chat_id)` with `settled IS NULL` |
| The app starts | `SELECT DISTINCT chat_id` over rows newer than 2 hours (`RECENT_CHAT_MS`) |
| Sign-out | One delete of the executor row, with the cascade |

### Executor ID lifecycle

1. The first open for a user on this install creates the ID with the injected `newId` (`Crypto.randomUUID` in production).
2. Each later open for the same user reads it.
3. Sign-out or an account switch deletes the executor row and, by the cascade, every call row of that user (N21-D6).
4. An open for another user deletes the executor row of the first user. That user signed out at some point.
5. A reinstall loses the file, so the install gets a new ID. A new ID never takes over a task (`W:src/direct/agent.ts:94`, node 06 design line 506).
6. An iCloud restore can clone the file to a second phone. A live delivery goes only to the bound connection (`W:src/direct/agent.ts:57-64`). The clone has no receipt for later calls, so a redispatch gives `observe_unknown`, never `execute` (C:3835-3836). The Worker fix makes a clone take the binding at each of its resumes (section "The Worker fix").

### Module map

```text
app/_layout.tsx ................................ injects the agent factory, mounts AgentBrowserHost
app/(dev)/agent-lab.tsx ........................ Debug-only route; requires src/agent/lab only under __DEV__
src/components/chat/ChatProvider.tsx ........... bindChatAgent at the first observation and each change; agent in the context
src/lib/chat-api.ts ............................ setChatAgentFactory, bindChatAgent, agent getter per session, closeSession skips a held chat
src/lib/chat/agent-binding.ts .................. pure: the current agent, its factory and its holds
src/lib/chat/stream/ChatTransportSession.ts .... + SessionAgent, AgentLink, AgentClaim
src/lib/chat/stream/direct-frames.ts ........... keeps the advertisement, builds the resume with the hello
src/lib/chat/stream/worker-frames.ts ........... no render event for device tool names
src/lib/chat/stream/DirectChatSession.ts ....... hello, link, receive-first routing, keep-alive
src/agent/client/index.ts ...................... public, loads in vitest: types, createAgentClient, AGENT_CONTRACT
src/agent/client/api.ts ........................ public types: AgentClient, AgentControls, AgentUiPort, ControlAnswer and others
src/agent/client/contract.ts ................... AGENT_CONTRACT from contracts.lock.json
src/agent/client/sql.ts ........................ SqlPort, SqlValue
src/agent/client/ledger.ts ..................... schema, migration, UserLedger
src/agent/client/results.ts .................... pure: BrowserStep to StepRequest, outcomes to a validated frame
src/agent/client/agentClient.ts ................ per-user state, protocol, native calls
src/agent/client/expo-sql.ts ................... expo-sqlite SqlPort
src/agent/client/production.ts ................. createProductionAgent, AgentBrowserHost (only app/ and src/agent/lab/ import it)
src/agent/client/testing/sql-node.ts ........... node:sqlite SqlPort with a kill switch and the shared log
src/agent/client/testing/fake-native.ts ........ AgentBrowserNative from the golden pairs
src/agent/client/testing/fake-worker.ts ........ pure Worker model: real decideSubmission and validateToolResultForCall
src/agent/client/testing/log.ts ................ the shared ordered log
src/agent/client/testing/world.ts .............. the command language and the properties P1 to P5
src/agent/client/testing/lab-worker.ts ......... the scripted scenario for the agent lab, on fake-worker.ts
src/agent/lab/AgentLab.tsx ..................... the agent lab screen
scripts/agent-lab/worker.mjs ................... bundles lab-worker.ts with esbuild and serves it on ws://localhost:8787
```

From a frame to a native step the reader opens three files: `DirectChatSession.ts`, `agentClient.ts`, then `src/agent/browser/agentBrowser.ts`. `ledger.ts` and `results.ts` are leaves with narrow contracts.

| State | Owner | Others |
|---|---|---|
| Call rows, executor ID, owed set | `ledger.ts` | The agent reads them through `UserLedger` |
| Socket, connection, turn | `DirectChatSession` | The agent holds an `AgentLink`, which reads the session |
| Latest `TaskState` and latest step view per chat | `agentClient.ts` | Node 22 reads them through `task()` and `lastStep()` |
| Key queues, native mutex, pending Starts, open asks, per-link sent sets | `agentClient.ts` | none |
| The current agent and its factory | `agent-binding.ts` | `chat-api.ts` calls it |
| Session map | `chat-api.ts` | none |
| Native task scope and mode | Swift | The agent configures before each native call |

### Type sketch: the session port (`src/lib/chat/stream/ChatTransportSession.ts`)

```ts
import type { AgentHello } from '../../../agent/agent-contracts'

export type AgentClaim = 'consumed' | 'pass'

export interface AgentLink {
  readonly chatId: string
  readonly connectionId: string
  readonly live: boolean
  send(text: string): boolean
}

export interface SessionAgent {
  hello(): Promise<AgentHello | null>
  holds(chatId: string): boolean
  receive(link: AgentLink, frame: Readonly<Record<string, unknown>>): AgentClaim
}
```

The chat layer owns this port. The agent implements it.

### Type sketch: `src/lib/chat/agent-binding.ts`

```ts
import type { SessionAgent } from './stream/ChatTransportSession'

export interface BoundAgent extends SessionAgent {
  readonly userId: string
  stop(options: { readonly forget: boolean }): Promise<void>
}

export type AgentFactory<A extends BoundAgent> = (userId: string, openChat: (chatId: string) => void) => A

export interface AgentBinding<A extends BoundAgent> {
  setFactory(factory: AgentFactory<A> | null): void
  bind(userId: string | null, leaving: boolean, openChat: (chatId: string, userId: string) => void): A | null
  current(userId: string): A | null
  holds(userId: string, chatId: string): boolean
}

export function createAgentBinding<A extends BoundAgent>(): AgentBinding<A> {
  throw new Error('not implemented')
}
```

```text
bind(userId, leaving, openChat):
  if agent and (leaving or agent.userId != userId): void agent.stop({ forget: leaving }), agent = null
  if userId and no agent and factory: agent = factory(userId, chatId => openChat(chatId, userId))
  return agent
```

`chat-api.ts` uses one binding typed with `AgentClient` (a type-only import of `src/agent/client/index.ts`):

```ts
const agents = createAgentBinding<AgentClient>()
export const setChatAgentFactory = (factory: AgentFactory<AgentClient> | null): void => agents.setFactory(factory)
export function bindChatAgent(userId: string | null, leaving: boolean): AgentClient | null {
  throw new Error('not implemented')
}
```

`bindChatAgent` binds only when `chatTransport.kind === 'direct'`. Its `openChat` is `chatApi.preconnect(chatId, userId)`. `makeSession` passes `agent: () => agents.current(userId)` to `DirectChatSession`. `closeSession` returns early when `agents.holds(userId, chatId)` is true. `closeAllSessions` still closes every session, for the sign-out fence.

### Type sketch: `src/lib/chat/stream/direct-frames.ts`

```ts
export interface SessionReadyFrame {
  type: 'session_ready'
  protocol: 1
  connection_id: string
  expires_at: number
  advertised: boolean
}

export function parseSessionReady(raw: Record<string, unknown>): SessionReadyFrame | null {
  throw new Error('not implemented')
}

export function buildDirectResumeFrame(lastSeq: number, turnId: string | null, hello: AgentHello | null): DirectResumeFrame | AgentResume {
  throw new Error('not implemented')
}
```

`advertised` is `raw.agent !== undefined`. The phone does not judge the advertised version. `decideAgentAgreement` on the Worker does (C:3688-3697).

### Changes in `DirectChatSession.ts` (N21-D28)

```ts
export interface DirectChatSessionDeps {
  agent?: () => SessionAgent | null
}

interface Connection {
  agent: SessionAgent | null
  hello: AgentHello | null
  link: AgentLink | null
}
```

`deps.agent` is a getter. Each `connect` reads it once and keeps the result on the `Connection`. So a session made before the agent exists gets the agent at its next connect.

| Point | Today | Change |
|---|---|---|
| `connect` DCS:211-266 | In the background it marks a reconnect only with a turn (DCS:213-215). | Use `wanted()`. After the token, set `conn.agent = deps.agent?.() ?? null`, then `conn.hello = await conn.agent?.hello() ?? null`, then check `this.conn === conn` again. |
| `onHandshakeFrame` DCS:307-321 | v1 resume (DCS:320) | `if (!ready.advertised) conn.hello = null`. Send `buildDirectResumeFrame(stableSeq, turnId, conn.hello)`. |
| `onResumeFrame` DCS:333-340 | Passes the parsed frame only | Pass the raw frame too. |
| `onResumeComplete` DCS:345-384 | Drops `agent` and `task` | After `phase = 'ready'` (DCS:348) and with `conn.hello` set: `conn.link = this.linkFor(conn)`, then `conn.agent?.receive(conn.link, raw)`. The rest stays. |
| `onMessage` DCS:281-305 | Errors go first (DCS:291-294) | Before the error branch: `if (conn.link && conn.agent?.receive(conn.link, frame) === 'consumed') return`. |
| `lose` DCS:474 | Returns with no turn | `if (!this.wanted()) return`. With no turn, `unavailable` and `invalid` stop until the next foreground. |
| `recoverAuth` DCS:529-531 | Returns with no turn | `if (!this.wanted()) return` |
| `scheduleRetry` DCS:547-567 | Fails the turn after 3 tries | After 3 tries: `failTurn(...)`, then continue only if `held()`. The delay stays at the last value, 5 s. The timer callback checks `wanted()`, not `this.turn` (DCS:564). |
| `onForeground` DCS:606-623 | Reconnects only with a turn | Use `wanted()` at DCS:614 and DCS:622. A held chat with a ready connection calls `replaceConnection(conn, 'agent_foreground')`. |
| `endTurn` DCS:681-687 | Clears any pending reconnect | Clear it only when `!this.wanted()`. |
| new `wanted()` | none | `this.turn !== null \|\| this.held()` |
| new `held()` | none | `this.deps.agent?.()?.holds(this.chatId) === true` |
| new `linkFor(conn)` | none | See below. |

```ts
private linkFor(conn: Connection): AgentLink {
  throw new Error('not implemented')
}
```

```text
linkFor(conn):
  chatId        reads this.chatId (it follows onChatIdChange)
  connectionId  conn.connectionId, set by session_ready
  live          this.conn === conn and conn.phase === 'ready' and conn.socket?.readyState === OPEN
  send(text)    if not live: return false
                try conn.socket.send(text), return true
                catch: return false
```

`send()`, `abort()`, the echo logic, the replay buffer and the 180 s timer do not change. A device result is not a turn (constraint 12).

### How the task path fits the session

| Concern | Today | Design | Why it is enough |
|---|---|---|---|
| Hello in resume | v1 resume (DCS:320, `direct-frames.ts:99-101`). `parseSessionReady` drops `agent` (`direct-frames.ts:66-71`). | `connect` awaits `hello()` before it opens the socket. The resume carries `agent` only after the advertisement. | Constraint 15. No await sits between `session_ready` and the resume, so the 15 s budget (`W:src/direct/attachment.ts:38`) covers only the network. |
| Cold launch | The auth effect returns at the first observation (`ChatProvider.tsx:173-176`). | The first observation binds the agent too (call site 2). | The auth effect (`:170`) runs in the same effect flush as the init effect (`:130`), before the render that `setIsInitialized(true)` causes (`:136`, `:163`). So the preconnect effect (`:219-222`) runs after the bind, and its `connect` reads the agent. |
| Turn-less frames | Dropped (DCS:386-388). Replay kept only with a turn (DCS:342). | The link exists from the ready `resume_complete`. Each frame of a ready connection goes to `receive` first. | Replay arrives in phase `resuming`, before the link exists. So replay never reaches the agent (constraint 7). |
| Non-turn send | `send()` refuses a second frame (DCS:165). | `link.send(text)` on the current ready connection. It returns false on a stale link. | No turn, no echo, no timer. A stale link cannot send, so a result never goes out on an older socket (gap 3). |
| Device `tool_use` during an open turn | Becomes a render card (`worker-frames.ts:125-138`). | The agent consumes it before `forwardContent`. `workerFrameToEvent` also returns null for device names in `tool_use`. | The Worker sends `tool_use_start` for display tools only (reconciliation item 1). |
| Error frames without `turn_id` | End the open turn (DCS:443-446). | The agent consumes an error with `request_id`, with a buying-only code, or with a `turn_id` that it sent on this link. | Heartbeat errors (`W:src/durable-objects/chat-direct.ts:193`) and Start errors (`W:src/buying/start-grant.ts:126-132`) never touch the chat turn. |
| Keep-alive | An idle socket never reconnects. | `wanted()` at each reconnect point. A held chat retries without a limit at 5 s while in the foreground. | The task chat reconnects whatever chat the UI shows. |
| UI shows another chat | `switchConversation` keeps the old session (`ChatProvider.tsx:451-470`). `endActiveChat` closes it (`:487`). | `closeSession` skips a held chat. After a relaunch the agent opens each recovering chat through `openChat`. | One socket per chat (constraint 19), owned by the registry. |
| 180 s turn timer | Rearmed by `turn_begin` and mapped events (DCS:391, DCS:414). | No change. | Each device wait ends the attempt with `turn_end` `waiting_tool` (`W:src/llm/run-outcome.ts:47-48`). The session ends the client turn on any `turn_end` (DCS:394-400). Agent frames never rearm or fail the timer, because the agent consumes them first. |
| Half-open socket (gap 4) | None | A held chat replaces its ready connection at each foreground return. | The resume runs the redispatch and the reconcile again. |
| `turn_end` for a submission (`W:src/durable-objects/chat-direct.ts:381-383`) | Ignored because no turn matches | The agent consumes a `turn_end` whose `turn_id` it sent on this link. | It never reaches the chat path. |

### Type sketch: `src/agent/client/sql.ts` and `ledger.ts`

```ts
export type SqlValue = string | number | null

export interface SqlPort {
  run(sql: string, params?: readonly SqlValue[]): Promise<{ readonly changes: number }>
  all(sql: string, params?: readonly SqlValue[]): Promise<ReadonlyArray<Readonly<Record<string, unknown>>>>
}
```

```ts
declare const callKeyBrand: unique symbol

export interface CallKey {
  readonly userId: string
  readonly chatId: string
  readonly toolUseId: string
  readonly [callKeyBrand]: true
}

export type Settlement =
  | ToolResultAck['disposition']
  | 'result_conflict'
  | 'turn_conflict'
  | 'unknown_call'
  | 'executor_mismatch'

export interface StoredFrame {
  readonly submissionId: string
  readonly text: string
}

export interface CallRecord {
  readonly key: CallKey
  readonly taskId: string
  readonly callJson: string
  readonly frame: StoredFrame | null
  readonly settled: Settlement | 'task_final' | null
  readonly conflictJson: string | null
}

export interface Receipt {
  readonly taskId: string
  readonly callJson: string
}

export class LedgerTooNew extends Error {}
export class LedgerRefused extends Error {}

export interface UserLedger {
  readonly userId: string
  readonly executorId: string
  readonly chatsToOpen: readonly string[]
  key(chatId: string, toolUseId: string): CallKey
  find(key: CallKey): Promise<CallRecord | null>
  open(chatId: string): Promise<readonly CallRecord[]>
  claim(key: CallKey, receipt: Receipt, now: number): Promise<'claimed' | CallRecord>
  storeFrame(key: CallKey, receipt: Receipt, frame: StoredFrame, now: number): Promise<void>
  settle(key: CallKey, submissionId: string, settlement: Settlement, now: number): Promise<boolean>
  closeFinal(key: CallKey, now: number): Promise<boolean>
  recordConflict(key: CallKey, callJson: string): Promise<void>
  owes(chatId: string): boolean
  forget(): Promise<void>
}

export const RECENT_CHAT_MS = 2 * 60 * 60 * 1000

export async function openUserLedger(sql: SqlPort, userId: string, newId: () => string, now: number): Promise<UserLedger> {
  throw new Error('not implemented')
}
```

`openUserLedger` sets the pragmas, migrates, deletes other users, prunes, loads or creates the executor ID, reads `chatsToOpen`, and loads the owed set. Only `key()` makes a `CallKey`, so each key carries the bound user. The wrapper parses each SQL row at this boundary. A row that does not parse throws, and the client stays off for that launch.

`owes(chatId)` reads one in-memory map of chat to owed tool use IDs (N21-D31). Only three methods write it: `openUserLedger` loads it, `storeFrame` adds the key after its SQL write, and `settle` removes the key after its SQL write changed one row. No other code writes it. This is the smaller of the two options of synthesis 8, because `holds()` must answer synchronously for the session.

`storeFrame` throws `LedgerRefused` when the upsert changes zero rows. Each SQL error propagates. The client does not catch either one inside a handler (N21-D15).

### Type sketch: `src/agent/client/api.ts` (public types)

```ts
import type {
  BuyingErrorCode,
  ConfirmListingInput,
  ConfirmListingResult,
  RequestHandoffInput,
  RequestHandoffResult,
  StepResult,
  StopAtPaymentInput,
  StopAtPaymentResult,
  TaskSettings,
  TaskState,
} from '../agent-contracts'
import type { SessionAgent } from '../../lib/chat/stream/ChatTransportSession'

export type ControlTool = 'confirm_listing' | 'request_handoff' | 'stop_at_payment'

interface ControlRequestBase {
  readonly chatId: string
  readonly toolUseId: string
  readonly recovered: boolean
}

export type ControlRequest =
  | (ControlRequestBase & { readonly tool: 'confirm_listing'; readonly input: ConfirmListingInput })
  | (ControlRequestBase & { readonly tool: 'request_handoff'; readonly input: RequestHandoffInput })
  | (ControlRequestBase & { readonly tool: 'stop_at_payment'; readonly input: StopAtPaymentInput })

export type ControlAnswer =
  | { readonly tool: 'confirm_listing'; readonly decision: ConfirmListingResult['decision'] }
  | {
      readonly tool: 'request_handoff'
      readonly outcome: RequestHandoffResult['outcome']
      readonly user_ms: RequestHandoffResult['user_ms']
      readonly host_approved?: RequestHandoffResult['host_approved']
    }
  | { readonly tool: 'stop_at_payment'; readonly outcome: StopAtPaymentResult['outcome'] }

export type AnswerFor<T extends ControlTool> = Extract<ControlAnswer, { readonly tool: T }>

export interface AgentUiPort {
  answer<R extends ControlRequest>(request: R, signal: AbortSignal): Promise<AnswerFor<R['tool']>>
}

export interface StartRequest {
  readonly chatId: string
  readonly toolUseId: string
  readonly targetId: string
  readonly settings: TaskSettings
}

export type StartOutcome =
  | { readonly kind: 'started' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'refused'; readonly code: BuyingErrorCode }
  | { readonly kind: 'unavailable'; readonly reason: 'not_ready' | 'no_open_start' | 'stopped' }

export type CancelStartOutcome = 'cancelled' | 'already_answered' | 'unavailable'

export interface StepView {
  readonly toolUseId: string
  readonly statusLine: string
  readonly results: StepResult['results']
}

export interface AgentControls {
  start(request: StartRequest): Promise<StartOutcome>
  cancelStart(chatId: string, toolUseId: string): Promise<CancelStartOutcome>
  task(chatId: string): TaskState | null
  lastStep(chatId: string): StepView | null
  subscribe(listener: () => void): () => void
  attachUi(port: AgentUiPort): () => void
}

export interface AgentClient extends SessionAgent, AgentControls {
  readonly userId: string
  stop(options: { readonly forget: boolean }): Promise<void>
}
```

The answer value types come from the contract result types (N21-D22). No hand-listed enum value exists. The port contract for node 22: resolve `request_handoff` `resolved` only after the UI has returned control to the agent with the native `resume()`. Else the observe after the answer gives a withheld page, which is still valid (D51).

`lastStep` derives from the stored result at store time: the `status_line` of the call and the `results` of the stored `StepResult` (synthesis 7). It is a view for the step feed, not state. A relaunch starts it empty.

### Type sketch: `src/agent/client/results.ts`

```ts
import type {
  BrowserStep,
  ConfirmListingInput,
  ContractId,
  NativeTaskContext,
  PageSnapshot,
  RequestHandoffInput,
  StartGrantFacts,
  StepRejectReason,
  StepReply,
  StepRequest,
  StopAtPaymentInput,
  TaskSpec,
  TaskStartGranted,
  TaskState,
} from '../agent-contracts'
import type { AgentBrowserErrorCode } from '../browser/agentBrowser'
import type { AnswerFor, ControlTool } from './api'

export const STEP_DEADLINE_MS = 30_000
export const LOAD_DEADLINE_MS = 30_000
export const OBSERVE_DEADLINE_MS = 10_000

interface CallBase {
  readonly toolUseId: string
  readonly taskId: string
  readonly executorId: string
}

export type HeldCall =
  | (CallBase & { readonly name: 'browser_step'; readonly input: BrowserStep })
  | (CallBase & { readonly name: 'confirm_listing'; readonly input: ConfirmListingInput })
  | (CallBase & { readonly name: 'request_handoff'; readonly input: RequestHandoffInput })
  | (CallBase & { readonly name: 'stop_at_payment'; readonly input: StopAtPaymentInput })
  | (CallBase & {
      readonly name: 'start_purchase_task'
      readonly spec: TaskSpec
      readonly contracts: ContractId
      readonly grant: StartGrantFacts | null
    })

export type UnknownReason = 'invalid_result' | 'no_response' | 'recovery_without_receipt' | 'app_restarted'

export type StepOutcome =
  | { readonly kind: 'reply'; readonly reply: StepReply }
  | { readonly kind: 'not_run'; readonly page: PageSnapshot | null }
  | { readonly kind: 'unknown'; readonly reason: UnknownReason; readonly page: PageSnapshot | null }
  | { readonly kind: 'rejected'; readonly reason: StepRejectReason }

export type ControlOutcome<T extends ControlTool> =
  | { readonly kind: 'answer'; readonly answer: AnswerFor<T>; readonly page: PageSnapshot | null }
  | { readonly kind: 'cancelled' }

export type StartOutcomeData =
  | { readonly kind: 'started'; readonly grant: TaskStartGranted; readonly page: PageSnapshot | null }
  | { readonly kind: 'cancelled' }

export type OutcomeFor<N extends HeldCall['name']> =
  N extends 'browser_step' ? StepOutcome
  : N extends 'start_purchase_task' ? StartOutcomeData
  : N extends ControlTool ? ControlOutcome<N>
  : never

export function toStepRequest(call: Extract<HeldCall, { name: 'browser_step' }>, spec: TaskSpec): StepRequest | null {
  throw new Error('not implemented')
}

export function stepOutcomeOf(code: AgentBrowserErrorCode): StepOutcome {
  throw new Error('not implemented')
}

export function nativeContext(task: TaskState, executorId: string, grant: TaskStartGranted | null): NativeTaskContext | null {
  throw new Error('not implemented')
}

export function buildResultFrame<C extends HeldCall>(call: C, outcome: OutcomeFor<C['name']>, submissionId: string): string {
  throw new Error('not implemented')
}
```

`stepOutcomeOf` holds the N21-D3 table in one place:

| `AgentBrowserErrorCode` (`src/agent/browser/agentBrowser.ts:30-32`) | Outcome |
|---|---|
| `invalid_request`, `invalid_call` | `rejected` `invalid_call` |
| `no_running_task` | `rejected` `no_running_task` |
| `busy`, `no_view` | `not_run`: `not_sent` at index 0, `after_failure` after it |
| `invalid_reply` | `unknown` `invalid_result` |
| `native_unresponsive` | `unknown` `no_response` |

`toStepRequest` resolves `navigate` and `new_tab` `target_id` to the target URL of the pinned `TaskSpec` (C:3858-3874). It picks `deadline_ms = STEP_DEADLINE_MS`. It returns null for an unknown target. The caller then uses `rejected` `invalid_call` and makes no native call.

`buildResultFrame` is the only producer of result frames (N21-D21):

```text
buildResultFrame(call, outcome, submissionId):
  persisted = { tool_use_id, name, input ({} for the Start), task_id, executor_id, grant, spec, contracts }
  for payload in ladder(call, outcome):
    frame = { type: 'tool_result', turn_id: submissionId, tool_use_id, agent: { task_id, executor_id },
              content: [{ type: 'tool_result', tool_use_id, content: [{ type: 'json', json: payload }] }] }
    if parseContract('BuyingToolResultFrame', frame).ok and validateToolResultForCall(frame, persisted).ok:
      return JSON.stringify(frame)
  throw a bug error (a unit test proves that the last rung of each ladder passes)

ladder(browser_step, reply)    = [ fromReply, unknown(invalid_result, tsPage) ]
ladder(browser_step, not_run)  = [ notRun(page or tsPage), unknown(invalid_result, tsPage) ]
ladder(browser_step, unknown)  = [ unknown(reason, page or tsPage), unknown(reason, tsPage) ]
ladder(browser_step, rejected) = [ rejected(reason, tsPage) ]
ladder(confirm_listing, answer)                   = [ answer, cancelled ]
ladder(request_handoff, answer)                   = [ answer plus page, answer without page, cancelled ]
ladder(stop_at_payment, confirmation_seen)        = [ answer plus confirmation page, user_says_ordered, cancelled ]
ladder(stop_at_payment, other answer)             = [ answer, cancelled ]
ladder(control, cancelled)                        = [ cancelled ]
ladder(start, started)         = [ started(page), started(unavailable snapshot), cancelled ]
ladder(start, cancelled)       = [ cancelled ]

fromReply(reply):
  results = reply.results, each with ref and target_id replaced by actionEcho(call action i) (C:2119-2124)
  page    = reply.page plus renderLastSection({ kind: 'actions', actions: n, took_ms: act_ms, results }) (C:2806)
            unless the page is withheld (observation '' and withheld: 'user_control', C:2979-2984)
  payload = { ...page, source: 'phone', tool_use_id, results, timings }
tsPage(last) = renderObservation of an unavailable page at UNAVAILABLE_URL (C:494, C:2821) plus last
```

The echo rewrite fixes the `new_tab` `target_id` gap (context section 5.2 rule 3) at the builder. A withheld page keeps no `[last]` section, so D51 holds. The `stop_at_payment` rung `user_says_ordered` is N21-D49.

### Type sketch: `src/agent/client/agentClient.ts`

```ts
import type { AgentBrowser } from '../browser/agentBrowser'
import type { AppLifecycle } from '../../lib/chat/stream/DirectChatSession'
import type { AgentClient } from './api'
import type { SqlPort } from './sql'

export interface AgentDeps {
  readonly userId: string
  readonly sql: SqlPort
  readonly browser: AgentBrowser
  readonly lifecycle: AppLifecycle
  readonly newId: () => string
  readonly now: () => number
  readonly openChat: (chatId: string) => void
  readonly log: (event: string, fields: Record<string, unknown>) => void
}

export function createAgentClient(deps: AgentDeps): AgentClient {
  throw new Error('not implemented')
}
```

The private state of one instance:

```ts
interface LinkState {
  readonly link: AgentLink
  readonly ready: boolean
  readonly sent: Set<string>
}

interface PendingStart {
  readonly key: CallKey
  readonly requestId: string
  readonly text: string
  readonly settle: (outcome: StartOutcome) => void
}

interface AgentState {
  ledger: Promise<UserLedger | null>
  phase: 'running' | 'halted' | 'stopped'
  ui: AgentUiPort | null
  heartbeat: ReturnType<typeof setInterval> | null
  readonly links: Map<string, LinkState>
  readonly tasks: Map<string, TaskState>
  readonly steps: Map<string, StepView>
  readonly recovering: Set<string>
  readonly queues: Map<string, Promise<void>>
  native: Promise<void>
  readonly starts: Map<string, PendingStart>
  readonly asks: Map<string, AbortController>
  readonly uiWaiters: Array<(port: AgentUiPort) => void>
  readonly listeners: Set<() => void>
}
```

### Tricky path: receive and the claim rule

The claim rule runs synchronously in `receive`. It reads only the frame and the sent set of the link. It never awaits.

```text
receive(link, frame):
  if phase == 'stopped': return 'pass'
  switch frame.type:
    'resume_complete'     onLinkReady(link, frame), return 'pass'        the session keeps its own handling
    'tool_use'            if 'agent' in frame: onDelivery(link, frame), return 'consumed'
    'tool_result_ack'     onAck(link, frame), return 'consumed'          the chat path drops acks (worker-frames.ts:220)
    'task_state'          onTaskState(link.chatId, frame), return 'consumed'
    'task_start_granted'  onGrant(link, frame), return 'consumed'
    'cancel_step'         log, return 'consumed'                          node 10 owns it (N21-D7)
    'turn_end'            if sent(link).has(frame.turn_id): return 'consumed'
    'error'               if frame.request_id is a string
                             or BUYING_ONLY.has(frame.code)
                             or sent(link).has(frame.turn_id):
                            onError(link, frame), return 'consumed'
  return 'pass'

BUYING_ONLY = BuyingErrorCode.options minus ChatErrorCode.options   (C:3569-3578, C:657), derived, never listed
```

Each handler returns at once when `phase` is `halted`. A halted client still claims its frames, so a buying error never ends a chat turn.

### Tricky path: delivery

```text
onDelivery(link, raw):
  parsed = parseContract('DeviceDelivery', raw)                       C:3491
  if not parsed.ok: log, return                                       the Worker validated it, so this is drift; the call expires
  d = parsed.value
  if normalizeUuid(d.agent.executor_id) != executorId
     or d.agent.connection_id != link.connectionId
     or d.agent.contracts.hash != AGENT_CONTRACT.hash: log, return    N21-D47
  key = ledger.key(link.chatId, d.block.id)
  serial(key, () => handleDelivery(key, d))

handleDelivery(key, d):
  call = heldCall(d)
  receipt = { taskId: d.agent.task_id, callJson: canonicalJson({ name, input }) }
  record = await ledger.find(key)
  if record and record.settled != null: log, return                   N21-D51: the Worker has no open call for a settled row
  decision = decideDeliveryHandling({ source: 'live', pending: d.pending === true,
             ledger: record and { receipt: true, result: record.frame != null,
                                  same_process: false, input_matches: record.callJson == receipt.callJson } })
  switch decision.handling:
    'resend_cached':   send(chat, record.frame)
    'conflict':        await ledger.recordConflict(key, receipt.callJson)
                       if record.frame: send(chat, record.frame)                       N21-D48
                       else: finish(key, receipt, call, unknownFor(call, 'recovery_without_receipt'))
    'execute':         if (await ledger.claim(key, receipt, now)) != 'claimed': throw  the queue makes this unreachable
                       finish(key, receipt, call, await perform(call))
    'observe_unknown': if record is null: await ledger.claim(key, receipt, now)
                       finish(key, receipt, call, await recover(call, decision.reason ?? 'app_restarted'))

perform(browser_step):
  task = tasks.get(chat) with task_id == call.taskId, else return rejected(no_running_task)
  request = toStepRequest(call, task.spec), else return rejected(invalid_call)
  return native(async () =>
    try: await configureTask(nativeContext(task, executorId, null)), return { kind: 'reply', reply: await step(request) }
    catch AgentBrowserError e: return stepOutcomeOf(e.code))

recover(browser_step, reason):                                        N21-D5: never run the actions
  page = native(() => try configureTask, then observe({ task_id, max_chars: OBSERVATION_MAX_UNITS, deadline_ms: OBSERVE_DEADLINE_MS }) catch null)
  return { kind: 'unknown', reason, page }

perform(control) and recover(control):                                N21-D5: ask the UI port again
  controller = new AbortController(), asks.set(key, controller)
  port = ui ?? await next attachUi
  try: answer = await port.answer({ tool, chatId, toolUseId, input, recovered }, controller.signal)
  catch: if controller.signal.aborted: return ABORTED                 the task went final (N21-D25)
         else: return { kind: 'cancelled' }                           the user dismissed the sheet (N21-D25)
  page = needsPage(answer) ? native(() => try configureTask, then observe catch null) : null
         needsPage: request_handoff 'resolved', stop_at_payment 'confirmation_seen'
  return { kind: 'answer', answer, page }

finish(key, receipt, call, outcome):
  if outcome is ABORTED or phase != 'running': return                  the row stays a receipt
  submissionId = newId()
  text = buildResultFrame(call, outcome, submissionId)
  await ledger.storeFrame(key, receipt, { submissionId, text }, now)
  if call.name == 'browser_step': steps.set(chat, view(call, text)), notify
  send(chat, { submissionId, text })

send(chatId, frame):                                                  the only sender of result frames (N21-D17)
  state = links.get(chatId)
  if no state or not state.ready or not state.link.live or state.sent.has(frame.submissionId): return
  if state.link.send(frame.text): state.sent.add(frame.submissionId)

serial(key, work):                                                    N21-D18
  previous = queues.get(key) ?? resolved
  next = previous.then(() => phase == 'running' ? work() : undefined).catch(halt)
  queues.set(key, next), and delete it when next settles and is still the tail

native(work):                                                         N21-D19
  previous = state.native
  result = previous.then(work)
  state.native = result.then(noop, noop)
  return result
```

The receipt comes before every native call: `perform` and `recover` run only after `claim` resolved. `finish` awaits `storeFrame` before `send`. When a handler runs, no other handler of its key is in flight, so `same_process` is false by construction.

### Tricky path: the ready-link reconcile (N21-D23)

A ready `resume_complete` opens a link. It is the only resend path for an unacked frame and the only recovery path for a receipt-only row. It is idempotent: a second run on the same link sends nothing new, because of the sent set.

```text
onLinkReady(link, raw):
  complete = parseContract('AgentResumeComplete', raw)                C:3431
  ready = complete.ok and complete.value.agent.status == 'ready'
  links.set(chat, { link, ready, sent: new Set() })
  recovering.delete(chat)
  if not ready: return                                                a contract mismatch keeps ordinary chat
  setTask(chat, complete.value.task)
  for row in await ledger.open(chat): serial(row.key, () => reconcile(row.key))
  for pending start of this chat: link.send(pending.text)             same request_id, the Worker replays the grant
  task = tasks.get(chat)
  if task and task.status == 'created' and task.start_grant and task.executor names this executor
     and no row and no pending start for its Start key:
    serial(startKey, () => recoverStart(task))                        a grant with no receipt after a restart
  heartbeatNow()

reconcile(key):
  row = await ledger.find(key)                                        read again behind any in-flight handler
  live = task of the chat has task_id == row.taskId and status not in FINAL_TASK_STATUSES (C:1312)
  apply the table below
```

| Row | Task of the row | Action |
|---|---|---|
| Frame stored, not settled | any | Send the stored frame, once per link. |
| Frame stored, settled | any | Nothing. |
| Receipt only, `browser_step` | live | Configure, observe, store and send every action `outcome_unknown/app_restarted`. |
| Receipt only, control tool | live | Ask the UI port again with `recovered: true`. Store and send the answer. |
| Receipt only, Start | live | Store and send `cancelled` (node 06 design line 536). |
| Receipt only | final, or older than the task of the snapshot | `closeFinal`: settle `task_final`, send nothing (N21-D14). |
| Receipt only | no snapshot (`task` is null) | Nothing. Keep the row. |

A chat holds at most one live task (N14-D4, a partial unique index in the Worker). So a snapshot with another `task_id` means that the task of the row is final.

"No handler of this process holds the key" holds for free. The reconcile job runs on the key queue after any in-flight handler of that key. An in-process handler always stores a frame, unless the client halted or the task went final. So a receipt-only row that the reconcile reads comes from an older process, or from an aborted ask of a final task.

A ready `resume_complete` has a null `task` when the chat has no task, or when the Worker snapshot fails its own check (`W:src/buying/task-store.ts:192-215`). The second case is a Worker fault, so the client keeps the row and does not guess.

### Tricky path: the Start (N21-D24)

```text
start({ chatId, toolUseId, targetId, settings }):
  if phase != 'running': return unavailable('stopped')
  task = tasks.get(chatId), require status 'created' and pending { phase: 'start', tool_use_id: toolUseId }, else unavailable('no_open_start')
  state = links.get(chatId), require ready and live, else unavailable('not_ready')
  request = { type: 'task_start', request_id: newId(), task_id, tool_use_id, executor_id, contracts: AGENT_CONTRACT, target_id, settings }
  parseContract('TaskStartRequest', request) must pass                C:3445
  promise = new pending start, starts.set(request_id, ...)
  state.link.send(JSON.stringify(request))
  return promise

onGrant(link, raw):
  grant = parseContract('TaskStartGranted', raw), else log and return
  pending = starts.get(normalizeUuid(grant.request_id)), else log and return     a grant for another install or a stale one
  check executor_id, connection_id == link.connectionId, task_id, tool_use_id, else log and return
  serial(pending.key, () => handleGrant(pending, grant))

handleGrant(pending, grant):
  starts.delete(pending.requestId)
  record = await ledger.find(key)
  if record and record.frame: send(chat, record.frame), pending.settle(from the stored status), return
  await ledger.claim(key, startReceipt(task_id), now)                 the load receipt (node 06 design line 535)
  page = await native(async () =>
    try: await configureTask(nativeContext(task, executorId, grant))
         return (await loadUrl({ task_id, request_id, url: target(grant.target_id).url, deadline_ms: LOAD_DEADLINE_MS })).page
    catch AgentBrowserError: return null)                             synthesis 3: started with the unavailable page
  finish(key, startReceipt, startCall(grant), { kind: 'started', grant, page })
  pending.settle({ kind: 'started' })

onError with request_id:
  pending = starts.get(normalizeUuid(request_id)), starts.delete, pending.settle({ kind: 'refused', code })

cancelStart(chatId, toolUseId):
  return a promise of serial(key, async () =>
    record = await ledger.find(key)
    if record and record.frame: return 'already_answered'
    settle every pending start of this key with { kind: 'cancelled' } and delete it
    finish(key, startReceipt(task_id), startCall(null), { kind: 'cancelled' })   the upsert inserts the row (synthesis 1)
    return 'cancelled')
  a grant that arrives later finds the stored frame and loads nothing

recoverStart(task):
  record = await ledger.find(key)
  if record and record.frame: send(chat, record.frame), return
  finish(key, startReceipt(task.task_id), startCall(grantFacts from task), { kind: 'cancelled' })   needs the Worker fix for gap 2
```

`startReceipt(taskId)` is `{ taskId, callJson: canonicalJson({ name: 'start_purchase_task', input: {} }) }`.

### Tricky path: acks and errors (N21-D26)

```text
onAck(link, raw):
  ack = parseContract('ToolResultAck', raw), else log and return
  key = ledger.key(link.chatId, ack.tool_use_id)
  if await ledger.settle(key, ack.turn_id, ack.disposition, now): notify

onError(link, raw):
  error = parseContract('BuyingErrorFrame', raw), else log and return
  request_id                              -> Start refusal, above
  turn_id of a submission sent on this link:
    result_conflict, turn_conflict        -> settle the row as that code
    tool_pending                          -> settle the row as 'unknown_call'     the Worker has no call with this ID
    executor_mismatch on a Start row      -> settle the row as 'executor_mismatch'  the Start is not ours (item 32)
    executor_mismatch, task_not_running, other -> keep the row owed, the next ready link resends
  no ID, code executor_mismatch or task_not_running -> a heartbeat answer: log, the next task_state decides
```

These run on the key queue of the row, so they cannot race the store of the same key. A `rejected` ack settles the row for good. The client never resends a rejected payload (node 06 design line 597).

### Tricky path: task snapshots, holds and heartbeats

```text
onTaskState(chat, raw):  parseContract('TaskStateFrame', raw), else log; then setTask(chat, frame.task)

setTask(chat, task):                                                  N21-D46
  null: delete the snapshot of this chat
  same task_id: keep the new one only when its revision >= the stored revision
  other task_id: replace
  notify listeners
  if task is final: abort the asks of that task, settle its pending starts 'cancelled'
  restartHeartbeat()

holds(chat) = phase == 'running' and (recovering.has(chat) or ledger.owes(chat) or liveTaskOfMine(chat))
liveTaskOfMine(chat) = task not in FINAL_TASK_STATUSES and normalizeUuid(task.executor.executor_id) == executorId

heartbeat timer, every HEARTBEAT_INTERVAL_MS (C:3410), only in the foreground (N21-D30):
  for the chat with liveTaskOfMine: if its link is ready and live, link.send({ type: 'heartbeat', task_id })
  lifecycle background clears the timer; foreground starts it again
  each ready link sends one heartbeat at once (heartbeatNow)

bind, in createAgentClient:
  ledger = openUserLedger(sql, userId, newId, now); a failure gives null and the agent stays off
  recovering = ledger.chatsToOpen, then openChat(chat) for each
hello(): ledger is null or phase != 'running' ? null : { protocol: 1, contracts: AGENT_CONTRACT, executor_id }   C:3417
```

`holds` is synchronous. The session calls it at each reconnect point.

### Tricky path: stop, sign-out and fail-stop

```text
stop({ forget }):                                                     N21-D6
  phase = 'stopped', clear the timer, abort every ask, settle pending starts unavailable('stopped')
  for a live task of mine: best effort browser.clearTask({ task_id })
  if forget: await ledger.forget()

halt(error):                                                          N21-D15
  if phase != 'running': return
  phase = 'halted', clear the timer, abort every ask, settle pending starts unavailable('stopped')
  log('agent_client.halted', { error: error.name })
```

After `halt`, no handler starts a native call or a send. A native call in flight finishes, and its `finish` returns early. Its row stays a receipt. The next launch reconciles it as `app_restarted`. `hello()` returns null, so the next socket of each chat sends a v1 resume and gets no device call. `holds()` returns false, so the keep-alive stops. Each error that leaves a handler calls `halt`: an SQL error, `LedgerRefused`, a claim that finds a row on the `execute` path, and a builder bug.

A native reply that arrives after `stop` writes nothing, because `finish` checks the phase. The forget path deletes the rows. A stopped client passes every frame, so the closing sockets behave as plain chat.

### Type sketch: production composition (`src/agent/client/production.ts`, `expo-sql.ts`)

```ts
export function createProductionAgent(userId: string, openChat: (chatId: string) => void): AgentClient {
  throw new Error('not implemented')
}

export function AgentBrowserHost(): ReactElement | null {
  throw new Error('not implemented')
}

export function expoSqlPort(databaseName: string): SqlPort {
  throw new Error('not implemented')
}
```

`createProductionAgent` passes `expoSqlPort('kyaloon-agent.db')`, `createAgentBrowser(AgentBrowserModule)`, `appLifecycle`, `Crypto.randomUUID`, `Date.now` and `console.info`. `expoSqlPort` opens the database on its first call with `openDatabaseAsync`. It maps `run` to `runAsync` and `all` to `getAllAsync`. `AgentBrowserHost` reads `useChatContext().agent`. With an agent, it loads the data store ID with `loadDataStoreId` (`src/agent/browser/dataStore.ts:10-17`) and renders one `AgentBrowserView` with an absolute fill behind the navigator (N21-D44). Without a mounted view each step gets `no_view` (`modules/agent-browser/ios/AgentBrowserModule.swift:49-53`). Node 22 moves the view to the front for a take-over.

### The agent lab (N21-D42)

The real-artifact check needs the real parts on a simulator with no real sign-in and no deployed Worker.

| Part | Lab choice | Why |
|---|---|---|
| Route | `app/(dev)/agent-lab.tsx` returns `<Redirect href="/" />` when `!__DEV__` (as `app/(dev)/browser-lab.tsx:66` does). Under `__DEV__` it calls `require('../../src/agent/lab/AgentLab')`. | Metro replaces `__DEV__` with `false` in a release build and drops the dead `require`. So the lab module never enters the release bundle. A check greps an exported release bundle for the lab marker string. |
| Auth | A lab `ChatAuth` that returns `{ kind: 'token', token: 'agent-lab', expiresAt: now + 3600 }`. | `DirectChatSession` reads only `deps.auth` (DCS:232). The lab builds its own session, so the lab needs no Supabase session. |
| Origin | `http://localhost:8787` passed straight to `DirectChatSession`. | `buildDirectChatWsUrl` turns `http:` into `ws:` (`direct-frames.ts:92-97`). The lab does not go through `resolveChatTransport`, which accepts `http:` only in dev (`src/lib/chat/transport-config.ts:26-28`). |
| Client | `createAgentClient` with `expoSqlPort('kyaloon-agent-lab.db')`, `createAgentBrowser(AgentBrowserModule)`, `appLifecycle`, user `agent-lab-user`. | The real client and the real ledger, in a separate file from user data. |
| View | One `AgentBrowserView` in the upper half of the screen, as the browser lab does (`app/(dev)/browser-lab.tsx:116`). | `withBridge` needs a mounted view. |
| Guard | The lab refuses to start while `useChatContext().agent` is not null. | Two clients must not share the one native controller. |
| Page | `https://example.com/` by default. | A real public page with a stable DOM. The scope host is `example.com`. |

The lab screen shows the ledger rows of the lab user, the frames in and out, and three buttons: Start, Run scenario, and Reset lab data. The scenario is in the scripted Worker.

The scripted Worker (N21-D43) is `scripts/agent-lab/worker.mjs`. It bundles `src/agent/client/testing/lab-worker.ts` with esbuild (a direct dev dependency, `package.json`) for Node. It serves the bundle behind a `ws` server on port 8787. `lab-worker.ts` wraps the pure `fake-worker.ts`. It speaks the real contract frames: `session_ready` with `agent`, `resume_begin`, `resume_complete` with `agent` and `task`, `task_state`, `task_start_granted`, `DeviceDelivery`, `tool_result_ack`, the redispatch with `pending: true`, and the rebind of the Worker fix. It runs the real `decideSubmission`, `validateToolResultForCall` and `submissionDigestInput`. A unit test parses every frame that the scenario sends with `parseContract`.

The scenario:

1. Create a task in `created` with a spec from `buildLabContext('https://example.com/', ids).spec` (`src/agent/browser/lab.ts:19`). Send `task_state`.
2. Grant the lab `task_start`. Admit the `started` result. Move the task to `running`.
3. Issue one `browser_step` with `[{ type: 'get_page_info' }, { type: 'scroll', direction: 'down' }]`. Ack the result `accepted`.
4. On a command from the terminal, issue a second `browser_step` and drop its ack. The operator kills the app after the result row exists. On relaunch, the redispatch arrives and the stored result goes out once more with the same digest.

### The exactly-once argument

| Rule | Where it holds | The test that proves it |
|---|---|---|
| At most one native step per call key | `perform` runs only for `execute`, after `claim` returned `'claimed'`. The insert succeeds once per key while the row exists. Only the settled prune and the executor delete remove rows, and a removed key never comes back from the Worker as a fresh live call. | P1 over random scripts and the kill-at-every-write test |
| The receipt comes before the side effect | `perform`, `recover` and `handleGrant` await `claim` before `configureTask`, `step`, `loadUrl` or the UI ask. `synchronous = FULL` makes the commit durable. | P3 on the shared ordered log |
| One result per call | `frame_json` is write-once in SQL. Every send reads the stored text. A second store halts the client. | P2, and the ledger test of a refused second frame |
| The ack is the commit point | `settled` changes only for an answer that names the stored `submission_id`. Until then each new ready link resends. | Notion test (b), and P4 |
| No retry after an unknown outcome | Only `execute` reaches `step`. Every native error becomes a result. | The `busy`, `invalid_reply` and `native_unresponsive` tests keep `step` at one call |
| I13 | A resend is the stored text with the same `turn_id` (C:3652-3661). | Notion test (b) compares bytes and the digest |
| I14 | The link exists only in phase `ready`. Only a parsed `DeviceDelivery` reaches `handleDelivery`. | The session test sends a `tool_use` with `agent` during `resuming` |
| The pending rule | `decideDeliveryHandling` gives `observe_unknown` for `pending: true` without a receipt. The client calls the contract function and does not copy it. | Notion test (d) and the `neg-delivery-*` cases of `src/agent/contracts/examples/negotiation.json` |
| No stall | A rejected ask stores `cancelled`. A native error stores a result. A receipt-only row reconciles on the next ready link. | The reconcile table tests |
| No work after a fault | Any handler error halts the client. | The fail-stop test and the kill-at-every-write test |

### The test kit and the properties (N21-D38, N21-D40, N21-D41)

The kit has four parts in `src/agent/client/testing/`. None of them loads a native module.

- `sql-node.ts`: `nodeSqlPort(path, log)` wraps a `DatabaseSync` from `node:sqlite`. It converts `changes` from `number | bigint` to `number` (`node_modules/@types/node/sqlite.d.ts:837`). `killAfterWrites(k)` closes the handle after k more `run` calls, so an open transaction rolls back. Each later call throws. Each `run` appends `{ kind: 'sql', sql, params }` to the shared log.
- `fake-native.ts`: an `AgentBrowserNative` (`src/agent/browser/agentBrowser.ts:20-28`) that answers `step` from the golden pairs in `modules/agent-browser/golden/` through `import.meta.glob`. It counts `step` and `loadUrl` per `tool_use_id` and `request_id` across processes. It holds each reply until the test releases it. `touch(afterAction)` gives `StepReply.takeover.json`. A process view `forProcess(n)` drops the pending replies of a killed process. Each call appends `{ kind: 'native', op, id, process }` to the log.
- `fake-worker.ts`: a pure model of the Worker call ledger. It issues one device call at a time to the bound link. It answers each result with `validateToolResultForCall` and the real `decideSubmission` (C:3778), with `submissionDigestInput` (C:3652) as the digest. It rebinds the live task on each resume (the Worker fix) and redispatches the open call with `pending: true`. It can lose an ack, keep a link half-open, and expire a call to `no_response`.
- `log.ts`: the shared ordered log of SQL statements, native calls and sends.

`world.ts` (written with the client) drives one or more client processes on one temp SQLite file, with fake sockets that implement `AgentLink`. The command language (graft from C1):

```ts
export type Command =
  | { readonly kind: 'issue'; readonly call: BrowserStepSeed }
  | { readonly kind: 'reply'; readonly pick: number }
  | { readonly kind: 'lose_ack' }
  | { readonly kind: 'drop_socket' }
  | { readonly kind: 'reconnect' }
  | { readonly kind: 'kill'; readonly afterWrites: number }
  | { readonly kind: 'touch'; readonly afterAction: number }
  | { readonly kind: 'background'; readonly on: boolean }
  | { readonly kind: 'answer'; readonly pick: number }
  | { readonly kind: 'heal' }
```

`heal` brings the app to the foreground, opens a fresh link, releases every native reply and delivers every ack, until no row is open or nothing changes.

The properties, checked after each script:

- **P1.** For each call key, the log holds at most one native `step` across all processes.
- **P2.** For each call key, every `tool_result` send carries the same text.
- **P3.** Every `tool_result` send comes after the SQL write that stored its text. Every native call for a key comes after the claim write of that key.
- **P4.** After `heal`, the fake Worker has no open call. Each call has exactly one accepted digest, and no `rejected`, `turn_conflict` or `result_conflict` answer. Each phone row has a settlement.
- **P5.** No `tool_result` send happens on a link that is not ready. No frame of the resume window reaches the agent.

The kill-at-every-write test (graft from C2) runs one call to completion and counts its SQL writes N. Then for each k in 0..N it runs the call again on a new temp file, kills the process after write k, opens a new client on the same file, heals, and checks P1 to P5.

### Interface depth

The public surface for node 22 is six methods and one port. The surface for the app is `setChatAgentFactory` and `bindChatAgent`. The session sees a three-method port and a four-member link.

Behind that surface the client hides:

- the SQL schema, its migration and the executor ID lifecycle
- the delivery matrix, the receipt order and the reconcile table
- the native mapping, the result builder and its ladder
- the resend rules and the ack rules
- the Start protocol and its restart rule
- the heartbeat, the keep-alive rule and the fail-stop

Node 22 never sees a wire frame, a call key, a submission ID or a native error. The session never sees a buying frame type. It reads only the advertisement flag.

### What the design does not do

- It does not send `abort`, handle `cancel_step` or draw a Stop button (N21-D7).
- It does not set `takeover_ms` (N21-D7).
- It adds no phone detection for gap 1 (N21-D2).
- It does not route a device result through `submitToolUse` or `runTurn` (constraint 12).
- It does not draw a Start card, a sheet or a step feed (N21-D1).
- It does not show the frames of the driving run (N21-D35).
- It keeps no copy of native state (N21-D20).

## The Worker fix (kyaloonAI#43, N21-D50)

Today `rebindExecutor` has one caller, inside the open-call loop of `redispatchPending` (`W:src/direct/agent.ts:92-98`). A resume with no open device call never rebinds (gap 1). A granted Start is not a device call, so it is never rebound (gap 2). `bindConnection` updates the task row (`W:src/buying/task-store.ts:90-94`). The grant replay, the Start result check and the heartbeat all read that row (`W:src/buying/start-grant.ts:68-84`, `W:src/direct/results.ts:148-159`, `W:src/direct/agent.ts:117-119`). So one rebind of the task row on each negotiated resume closes both gaps.

`W:src/direct/agent.ts`:

```ts
export function rebindOnResume(ctx: DurableObjectState, att: DirectAttachment, task: TaskState | null, hooks: BuyingHooks): boolean {
  throw new Error('not implemented');
}
```

```text
rebindOnResume(ctx, att, task, hooks):
  agent = att.agent
  if agent?.ready != true or task is null: return false
  if task.status in FINAL_TASK_STATUSES or task.executor is null: return false
  if normalizeUuid(task.executor.executor_id) != agent.executor_id: return false    a new executor never takes over
  if task.executor.connection_id == att.connection_id: return false
  return new ChatStore(ctx.storage).transaction(tx => hooks.rebindExecutor(tx, task.task_id, agent.executor_id, att.connection_id))
```

`W:src/durable-objects/chat-direct.ts:243-251` changes order in the same synchronous segment:

1. Build `saved` (today `:248`) before the task read.
2. Read `before = currentTaskState(ctx.storage)` when `saved.agent?.ready` is true.
3. Call `rebindOnResume(ctx, saved, before, hooks)`.
4. Read `task = currentTaskState(ctx.storage)` for `resume_complete` (today `:245`). It now names the new connection.
5. Send `resume_complete`, call `ws.serializeAttachment(saved)`, then `redispatchPending` as today.

The hooks interface (`W:src/buying/hooks.ts:61-79`) does not change. No other frame can pass, because the segment has no await (`W:src/durable-objects/chat-direct.ts:215-219`).

The per-call rebind inside `redispatchPending` is now a no-op for the latest task. The Worker owner deletes it when the redispatch tests (`W:tests/direct/agent.test.ts:103-119`) pass without it (synthesis). `rebindExecutor` stays, because `rebindOnResume` calls it.

Tests in `W:tests/direct/agent.test.ts` and `W:tests/buying/start.test.ts`:

1. A running task with no open device call: a second socket of the same executor negotiates. The task row holds its connection. A heartbeat on it gets no `executor_mismatch`.
2. `resume_complete.task.executor.connection_id` equals the new connection.
3. A grant on socket 1, a close, a negotiate on socket 2, then `started` on socket 2: the ack is `accepted`. A `task_start` replay on socket 2 returns the socket 2 `connection_id`.
4. Another executor negotiates: no rebind.
5. A final task: no rebind. The gate off (`NO_BUYING`): no rebind.

The PR text names one wider hazard. A cloned install with the same executor ID (iCloud restore) now takes the binding at each resume, not only when a call is open.

## Synthesis decision

**Base:** candidate 3, "the agent rides the chat session". The judge and the parent agree.

**Judge scores** (of 30): C1 24, C2 23, C3 24. The tie breaks on fit and on the one-way door. C3 alone handles the cold launch, the `endTurn` reconnect clear, retry past three tries and the submission `turn_end`. It has the smallest schema and tests the real SQL. No candidate can run a native step twice for one call key.

**Changes to the base.**

| # | Change | Where |
|---|---|---|
| 1 | A receipt before every result. `storeFrame` is an insert-if-absent upsert. Cancel before the grant and `recoverStart` store and send `cancelled`. | N21-D13, N21-D24 |
| 2 | The prune deletes only settled rows. | N21-D14 |
| 3 | No swallowed handler errors: fail-stop, `cancelled` for a rejected ask, `started` with the unavailable page after a native error. | N21-D15, N21-D24, N21-D25 |
| 4 | `production.ts` stays out of the static import graph of `chat-api.ts`. The factory goes in by injection. | N21-D32, N21-D36 |
| 5 | `ControlAnswer` derives from the contract result types. | N21-D22 |
| 6 | One native mutex across all keys. | N21-D19 |
| 7 | Base unit 9 leaves. `lastStep` exposes the latest step outcome per chat. | N21-D34, N21-D35 |
| 8 | `owed` is a set that only the ledger wrapper writes. | N21-D31 |

**Grafts.**

| Graft | Source | Where |
|---|---|---|
| Reconcile every unclosed row at each ready link, by a planner table cut to the C3 columns | C2 section 3.3 | N21-D23 |
| The kill-at-every-write test | C2 section 3.12 | N21-D41 |
| The test command language and the properties P1 to P5 | C1 section 5.1 | N21-D40 |
| The upsert that refuses a changed input and a changed frame, and the halt on a refused write | C1 section 1.1 | N21-D13, N21-D15 |
| Fail-stop on a ledger error | C1 section 3.5 | N21-D15 |
| A Worker fix with no hook change, reusing `rebindExecutor` | C1 section 6 | N21-D50 |

**Additions by this document.** Each one closes a hole that the merge of the base and the grafts left.

1. `task_id` on the row. The reconcile table needs the task of a receipt-only row, and the builder needs it for the frame.
2. The `task_final` settlement. Change 2 keeps unsettled rows forever, and the graft table keeps a receipt-only row of a final task until the prune. The settlement lets the prune delete it after 7 days.
3. The pure `agent-binding.ts`. No test can import `chat-api.ts` (judge fact 10), so the binding logic moves to a file that a test can import.
4. N21-D48, the conflict on a row with a stored frame. See "Owner decisions".

**Rejected.**

- The C1 reducer core. It keeps a second in-memory copy of each row and puts native op sequencing in the reducer. That is high reader load for no extra guarantee.
- The C2 `boot_id`, `version` and `work_json` columns. They put process mechanics into the one-way schema. The key queue answers `same_process`.
- The C2 chat-wide queue. It holds acks and task snapshots for up to 30 minutes behind a UI ask.
- The C2 heartbeat inside `DirectChatSession`. The heartbeat rule reads task state, which only the agent owns.
- The C1 and C2 `signIn` after `closeAllSessions`. It misses the cold launch.

## Tradeoffs accepted

- We accept that a redispatch waits behind a running step of the same call, up to about 100 s, in exchange for one concurrency rule with no locks.
- We accept that a recovery observe waits behind a step of another key on the native mutex, in exchange for no `busy` result from our own calls.
- We accept one extra reconnect at each foreground return of a held chat, in exchange for recovery from a half-open socket (gap 4).
- We accept that a session that the agent opens after a relaunch resumes from `last_seq` 0 and drops the replay, in exchange for no cursor state in the ledger.
- We accept one extra quick native call (`configureTask`) before each step, observe and load, in exchange for no copy of native state in JS.
- We accept storing the canonical call input as text, in exchange for no hash port in the client.
- We accept that a kill between the grant and the `started` result cancels the Start, in exchange for never loading a cart-add URL twice.
- We accept that `result_conflict`, `turn_conflict`, `tool_pending` and `rejected` settle a row for good, in exchange for no endless resends.
- We accept `cancelled` as the last rung of each control result, because no unknown outcome exists for these tools.
- We accept that a delivery that fails the `DeviceDelivery` schema gets no result and expires after 30 minutes. A result for an input that fails its schema can never pass `validateToolResultForCall` (C:3392-3393).
- We accept that a step that arrives while the app is in the background runs at once, and Swift returns `not_run` `app_background`, in exchange for no deferred state.
- We accept fail-stop on a storage error. A phone with a full disk stops buying until the next launch. The Worker closes the open call `no_response` after 30 minutes.
- We accept that a relaunch chat stays held while the Worker does not advertise buying, in exchange for no "agent off" signal in the session port.
- We accept that `node:sqlite` prints one `ExperimentalWarning` in Node 22, in exchange for tests on the real SQL.
- We accept that `lastStep` is empty after a relaunch, in exchange for no UI state in the ledger.

## Alternatives considered

1. **A pure reducer with an effect shell.** The durable row is already the state, so a reducer keeps a second copy in memory. The shell interprets about eight effect kinds. The decisions that need purity are already pure contract functions. It hides less I/O order and exposes no less to callers.
2. **A write-ahead log with one reconcile procedure as the only path.** A live delivery needs an immediate handler, so reconcile cannot be the only path without a delay on each step. The design keeps the reconcile for resends and recovery only.
3. **A dedicated agent socket per task chat.** Two negotiated sockets of one executor fight for the binding (gap 3, `W:src/direct/agent.ts:98`). It uses one of three sockets per owner (`W:src/durable-objects/chat-direct.ts:42`).
4. **The agent inside `DirectChatSession`.** The session is per chat and the agent state is per user. Tests would need sockets for the ledger logic.
5. **A memory fake behind a domain `Ledger` interface.** Two implementations of the same rules drift, and the SQL guards go untested. `node:sqlite` removes the need.
6. **The executor ID in SecureStore, as `loadDataStoreId` does.** The keychain survives a reinstall and the SQLite file does not. That breaks shared fate (constraint 23).
7. **The Notion stages `received_at`, `executed_at`, `sent_at`.** `sent_at` records a socket send, which proves nothing (C:803).
8. **A process ID column for `same_process`.** The key queue makes `same_process` false whenever a handler runs, so the column decides nothing.

## Owner decisions

Each row is a default that the implementation applies. The owner can change it.

| # | Decision | Default |
|---|---|---|
| D1 | Boundary of node 21 and node 22 | Node 21 owns every device protocol and the Start. Node 22 owns the UI (N21-D1). |
| D2 | Worker gaps 1 and 2 | Worker fix on kyaloonAI#43 (N21-D2, N21-D50). |
| D3 | Results after a native failure | As in N21-D3. |
| D4 | The `conflict` decision | Never run. Unknown for the new input when the row has no frame. See N21-D48. |
| D5 | `observe_unknown` | Observe and send unknown for `browser_step`. Ask again for a control tool. |
| D6 | Sign-out mid-task | Fence: stop, close, delete. |
| D7 | Out of scope | `takeover_ms`, `payment_started`, `abort`, `cancel_step`, Stop. |
| D8 | Storage and test tools | expo-sqlite only. Ports. fast-check as dev dependencies. |
| D9 | Code rules | No comments, no contract edits, strict TypeScript. |
| N21-D14 | Receipt-only rows of a final task | Settle `task_final` and prune after 7 days. |
| N21-D44 | Production view placement | One view with an absolute fill behind the navigator, while an agent exists. |
| N21-D45 | Direct transport in alpha | The owner sets `EXPO_PUBLIC_CHAT_API_URL` in the EAS `preview` environment. |
| N21-D48 | A conflict on a row with a stored frame | Keep the one stored frame and resend it while unsettled. The Worker answers it, and the row settles. The alternative sends a second frame for the new input under a new submission ID. That breaks "one result text per key" in the ledger. |
| N21-D49 | `stop_at_payment` `confirmation_seen` with no valid page | Fall back to `user_says_ordered`, then `cancelled`. |
| N21-D42 | Agent lab sign-in | The lab runs only while no production agent exists, that is, while signed out or on the legacy transport. |
| N21-D43 | The `ws` package | An exact dev dependency at 8.22.0, the version that the lockfile already resolves. |
| N21-D28 | Retry of a held chat | No limit, 5 s apart, in the foreground only. |
| Q-a | A kill during a user take-over | The kill ends the take-over. Swift returns to `agent` mode (context question 9). |
| Q-b | The composer during a live task | Node 22 decides. A user message during a device wait gets `tool_pending` (constraint 26). |
| N21-D53 | Text and activity lines of a task run on the chat screen (review item 2) | The owner chose the chat-level listener (2026-10-15, through the review session: "do all the fixes"). The Start result and each device result start a new run under the submission ID, so no client turn is open. With no open turn, `DirectChatSession` sends each content frame of a held chat to `onRunEvent(chatId, event, runId)`. The run ID is the `turn_id` of the last `turn_begin`, or `run-<connection_id>` for a run that began before this connection. A `turn_end` that reaches the session sends `done` and moves the resume cursor. `ChatProvider` feeds each event to `reduceEntry` through `reduceRunEvent`, the reducer of the turn path, for a chat that is in memory. Limits: frames that a reconnect replays are not shown until the next history load, and the agent consumes the `turn_end` of a run that its own submission started. The rejected alternative refetched the history on each `task_state` revision. |
| N21-D54 | A contract-hash mismatch on a control tool (review item 11) | The app keeps the `cancelled` answer. The control results have no mismatch outcome, and node 21 makes no contract change. The Worker reads `cancelled` as `user_cancelled`. The fix belongs to the Worker (fail the task `contract_mismatch` when the pinned task hash differs from the connection hash) or to the next contract release (a mismatch outcome). |

## Open questions and risks

1. Does a WKWebView behind the navigator run page timers and settle normally? The simulator run must answer this before node 22 places the view.
2. Is `recovery_without_receipt` the right reason for the D4 unknown result of `browser_step`? Nothing ran for the new input.
3. Does the owner accept the 30-minute stall before kyaloonAI#43 merges with the fix, when a reconnect falls inside a model step?
4. Does Metro drop the `require` under `__DEV__` in a release export? The plan checks it by a grep of the exported bundle. If the grep finds the lab, the plan moves the lab behind a build-time env check.
5. Does the iOS simulator allow `ws://localhost:8787` from the app? Metro already serves the dev bundle over `http://localhost`, so local networking works in a Debug build. The plan checks it first.
6. Risk: `STRICT` tables need SQLite 3.37 or later. expo-sqlite and Node 22 both bundle a newer SQLite. The ledger test reads `sqlite_version()`.
7. Risk: a chat with many owed rows could pass the limit of 60 frames per 60 s (`W:src/direct/attachment.ts:39-40`). One device call at a time per chat keeps this to one or two rows in practice.
8. Risk: `chat_meta` can change a chat ID (`DCS:419-425`). The link reads the current ID, but the maps of the client keep the old ID. A task chat never changes its ID, because only a new draft chat gets a server ID.

## Implementation reconciliation

Owner K (commits `82f9470`, `093c7c3`, `c8dfa58`), accepted by the parent:

1. The Worker sends `tool_use_start` only for display-effect tools (`W:src/llm/model-step.ts:239`). Device tools are not in that list (`W:src/llm/tool_specs.ts:581-588`). So the device filter of N21-D29 applies to `tool_use` only. The rows of this document and of the context document that say device tools get `tool_use_start` are wrong. Owner S filters `tool_use` and adds no `tool_use_start` filter.
2. `nodeSqlPort` runs every statement with `prepare().run()`, not `exec`, because `exec` returns no `changes` and `runAsync` of expo-sqlite prepares one statement. The ledger sends one statement per call.
3. `failNext` of the fake native resolves the error envelope `{"ok":false,"error":code}`, as Swift does (`modules/agent-browser/ios/AgentBrowserModule.swift:59-63`). A rejection would give the code `other`.
4. The fake native picks a default reply only from goldens with no withheld page and every result `ok`. `answerWith(name)` pins one golden. Several golden requests are identical, so a match by request cannot pick one reply.
5. The fake Worker runs `validateToolResultForCall` but not `parseContract('BuyingToolResultFrame')` before admission, as `W:src/direct/results.ts:118` does.
6. The fake Worker keeps two real limits: 60 frames in 60 s per socket and 3 open sockets. The world of C6 moves the clock forward and closes old sockets.

Owners L, R, S, H and W, accepted by the parent:

7. Owner L: `CallKey` uses a real `Symbol` brand, so `key()` builds a key with no cast. A row that does not parse throws `LedgerCorrupt`. `chatsToOpen` reads `received_at > now - RECENT_CHAT_MS`. The executor ID is stored through `normalizeUuid`. `forget()` does not clear the owed map, because the client is stopped by then.
8. Owner R and the parent: a `request_handoff` answer `resolved` with no observed page sends `resolved` with the unavailable page (`e4a3cb8`). The contract needs some page for `resolved` (C:3268). Before this fix the ladder fell to `cancelled`, and the model read a cancel that the user did not make.
9. Owner S: `helloOf` turns a rejected `hello()` into null, so the chat sends the v1 resume. A `hello()` that never settles still blocks the connect. So the client bounds `hello()` with `HELLO_TIMEOUT_MS = 2000`: when the ledger is not open in time, `hello()` returns null and the chat stays plain until its next connect (N21-D52).
10. Owner H: `step-drop-ack` drops the result frame before the fake Worker reads it, so the call stays open and the next resume redispatches it. The release bundle check must use `LC_ALL=C grep -rla`, because a plain `grep -rl` finds nothing in the Hermes `.hbc` file under a UTF-8 locale.
11. Owner W: the per-call rebind in `redispatchPending` stays. Three tests in `W:tests/direct/agent.test.ts` use fake hooks with no task row, and it also covers an open call of an older task. `W:tests/buying/start.test.ts:313-317` now sends the stale Start result from the older socket, because the newer socket of the same executor holds the binding after its resume. The flaky alarm test polls for the alarm (`e6cd299`): the constructor is correct, the alarm fires at once for the pending run, and `getAlarm()` reads null until the claim sets the lease alarm.
12. Plan change: owner C builds C1 to C5. A separate owner J builds C6 and C7 (the world, the properties, the kill test and the Notion tests) from this document, so the judge of the client is not its author.

Owner C (commits `d0517d7` to `27d5444`), accepted by the parent:

13. `src/agent/client/testing/client-rig.ts` is a shared test rig for the client tests: one temp SQLite file, one fake native, one fake Worker, and one client per process.
14. `LinkState.sent` maps a submission ID to its tool use ID, because a result error frame names only its `turn_id`.
15. A pending Start leaves `starts` when `start` resolves, not when the grant handler begins. So a reconnect during the load resends the same `task_start`, and the replayed grant waits on the key queue and resends the stored frame.
16. A `task_start` that fails its schema returns `refused` with `invalid_frame` and sends nothing. A grant for a settled Start row loads nothing. `cancelStart` returns `unavailable` for a final, missing or `task_final` Start. A task with no native context gives `rejected` `no_running_task` with no native call.
17. Known limits. A third input under one key with no stored frame makes `storeFrame` refuse, and the client halts. It never runs a second step. The reconcile of a receipt-only control row waits for a UI port with no time limit, so that key stays blocked until node 22 attaches a port. Node 22 implements `AgentUiPort.answer` as a named generic function with a mapped answer table, as `rigPort` in the rig does, because a contextually typed arrow needs a cast.

Review fix round (the verdict is in `docs/superpowers/trails/2026-10-15-node-21/interrogate-verdict.md`), accepted by the parent:

18. AO1. A final task, or a task of another executor, gets no native call and no UI ask. The check runs again inside the native mutex, just before the call. The row settles `task_final`.
19. AO2. When the phone `[last]` section pushes a valid native page over the unit cap, the builder renders the page again and cuts content, then landmarks, then `[read]` lines, so every native status survives. No Swift change.
20. AO3. The client claims an error frame only when it has `request_id`, names a submission sent on this link, or has no `turn_id` and a buying-only code. Other errors go to the chat turn.
21. AO4. The prune deletes every row older than `LOCAL_RECORD_RETENTION_MS`, settled or not. Only rows younger than `RECENT_CHAT_MS` reopen or hold a chat. A ready connection with no agreement clears `recovering` (AO15).
22. AO5 and R1. `hello()` returns null at once while no UI port is attached. The client calls `deps.refresh()` once each time the hello turns available. The session then gives each hello-less ready connection the hello (`refreshAgent`, AO14).
23. AO6. A delivery for this executor and connection with another contract hash gets `rejected` `contract_mismatch`, or `cancelled` for a control tool.
24. AO7 and J1. The chat stays held while a Start is pending. A refusal, the Start deadline (`START_TIMEOUT_MS`) and a final-task cancel go through the key queue. A user `start()` after a restart no longer blocks the recovery of a granted Start with no row.
25. AO8. `cancelStart` acts only for the open Start of the chat.
26. AO9 and AO10. `receive` catches, halts and returns `pass`. `halt` notifies the UI and replaces each ready link, so the next resume carries no hello.
27. AO11. One ack timer per link. A result or an owed row with no settle after `ACK_TIMEOUT_MS` (20 s) on a live link calls `link.replace('ack_timeout')`.
28. AO12. Schema v1 drops the `settled IN (...)` list and the partial index. A failed migration rolls back. The port does not cache a rejected open. `secure_delete` is on, and `forget()` checkpoints the WAL.
29. AO13. Each account has its own agent browser data store (`agent_browser_data_store_id.user.<userId>`). Sign-out forgets the key. The agent lab uses its own store and mounts no view while it is blocked. Follow-up: the native module has no call that removes a `WKWebsiteDataStore`, so the store of a signed-out account stays on disk.
30. AO16 and AO17. A held chat with no turn never redirects to sign-in, and the foreground replace never drops a connection with an open turn. The background view takes no touches and is hidden from accessibility. `closeSession` on a held chat aborts its open turn. The lab Worker listens on `127.0.0.1`.

Second fix-round review (`docs/superpowers/trails/2026-10-15-node-21/fixround-review.md`: 51 planted faults, 44 caught before these fixes), accepted by the parent:

31. F2 (refines item 24). `loadStart` checks the task again inside the native mutex, as `runStep` does. A closed task gets no load, its Start row settles `task_final`, and `start()` resolves `cancelled`.
32. F1 (refines items 25 and 27). `cancelStart` refuses a Start whose task is not `created`, has another task ID, or names another executor. A Start row that the Worker answers with `executor_mismatch` settles with the new settlement `executor_mismatch`. Device rows stay owed. The ack timer replaces a link at most once for each submission, so no error code drives an endless replace loop.
33. F3 (refines item 22). The session keeps a `refreshAgent` request that lands while the connection is still connecting or has an open turn. It applies the request when a connection is ready with no turn, or when the turn ends. A connection that sent the hello is never replaced.
34. F4 (refines item 29). In Swift, `AgentBrowserController.current` returns the last attached controller only while its view is in a window. The controller holds the view weakly. So a new account's agent can never drive the web view and cookies of the previous account. A step before the new view mounts gets `no_view`.
35. New tests cover four guards that planted faults showed untested: the final-task check of `handleDelivery` and of `askControl`, the agreement check of `send`, and the re-arm of the ack timer.

Third review round (RealDose `reports/pr-review-2026-10-15-kyaloonAI-43-kyaloon-app-23.md`, the kyaloon-app#23 section), accepted by the parent:

36. Item 1. `expoSqlPort` runs every `run` and `all` through one promise tail. expo-sqlite 58 runs `runAsync` on a concurrent queue and reads the connection-wide change count, so a claim could read `changes = 0` and halt the client.
37. Item 2. N21-D53. With no open client turn, the session sends the content frames of a held chat to `onRunEvent`, and `ChatProvider` feeds them to `reduceEntry` under the run ID.
38. Item 3. `AgentControls.phase()` returns `running`, `halted` or `stopped`. `task()` returns null while the client does not run. The client keeps its snapshots, so `stop` still clears the native task.
39. Item 4. The binding keeps a held session that the UI closed as released. It closes the session on the first agent change where `holds` is false. `getSession` takes a released session back. An agent stop closes every released session. `BoundAgent` gets `subscribe`. A hold that ends only by the 2-hour window of an owed row closes at the next agent change or at sign-out.
40. Item 5 (refines item 15). A Start keeps one `request_id` until the `expires_at` of its pending Start. Each ready link resends the request, and the chat stays held. `START_TIMEOUT_MS` answers only that `start()` call with `not_ready`. A retry reuses the `request_id`, and a late grant loads the page and sends `started`. A retry with other settings gets `request_conflict`.
41. Item 6. Reconcile closes a receipt-only row with `closedTask`, so the executor check matches the live path.
42. Item 7. Inside the native mutex, `runStep` and `loadStart` treat a chat with no task snapshot as closed.
43. Item 8. `createAgentBrowser` sends `configureTask`, `loadUrl`, `observe`, `step` and `clearTask` only after the previous of these calls settles in Swift. The backstop of each call covers its wait. `cancel` and `getMode` do not wait.
44. Item 9. The connection keeps `advertised` from `session_ready`. `refreshAgent` replaces a connection only when the Worker advertises the agent.
45. Item 10. The browser lab shows only the sign-out text and mounts no view while a production agent exists. Both labs pick their view through `labViewStore`.
46. Item 11. N21-D54. No app change.
47. Item 12. The PR body names the launch cost for each signed-in user on the direct transport: a hidden WKWebView, a keychain item and `kyaloon-agent.db`, before node 22 ships any UI.

## Next implementation step

Owner K writes the test kit and the shared port types, starting with the `node:sqlite` port and its kill switch.
