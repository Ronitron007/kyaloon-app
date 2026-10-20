# Node 21 simulator run (plan P3)

Date: 2026-10-15, 14:40 to 14:42 local time. Device: iOS simulator "iPhone 17", iOS 27.0. App: the Debug dev build of `abhay/node-21-agent-client` at `516994c`, with the Swift change of `9edaeaf`. Worker: the scripted lab Worker (`npm run lab:worker`) on `127.0.0.1:8787`. The app was signed out, so no production agent existed.

The run used the real `AgentClient`, the real expo-sqlite ledger (`kyaloon-agent-lab.db`), the real `AgentBrowser` with its WKWebView, and a real `DirectChatSession`. The lab Worker runs the contract's own `decideSubmission` and `validateToolResultForCall`.

## Results

| Check | Result |
|---|---|
| SQLite on the device accepts the schema (`STRICT`, `ON CONFLICT DO NOTHING`) | Pass: changes 1 then 0, SQLite 3.53.3 |
| `ws://localhost` reaches a Worker that listens on `127.0.0.1` only | Pass |
| The resume carries the hello after `session_ready.agent`, and the agreement is `ready` | Pass |
| Start: `task_start`, the grant, one `loadUrl` of `https://example.com/`, a `started` result, ack `accepted` | Pass |
| A device call outside any user turn runs one native `step` (`get_page_info`, `scroll`), both `ok`, ack `accepted` | Pass. The screenshot shows the page scrolled down. |
| Kill test: the Worker drops the result of `tu_5_0`, the row stores frame `fa4c7c24…` and stays open, then the app is killed | Row open before the kill (`run-2-before-kill.png`) |
| After the relaunch: the chat reopens, replayed frames run nothing, the Worker resends the call with `pending: true` | Pass |
| The phone resends the stored frame with the same submission ID and digest (`9e8504c0`), and runs no second native step | Pass: one `native step tu_5_0` line in the whole run, ack `accepted` |
| The Worker binding moves to the new connection, and heartbeats go out | Pass |
| Final Worker state: no open call, each call answered exactly once | Pass: `tu_1_0`, `tu_3_0`, `tu_5_0` each `["accepted"]` |

## Evidence

- Screenshots in this folder: `run-1-lab-ready.png`, `run-2-before-kill.png`, `run-3-after-relaunch.png`.
- The full app and Worker logs of the run are in the local `.audit/node-21-sim/` folder of the worktree.

## Not covered

A real merchant page and a real model. The run used `example.com` and scripted calls. Node 28 owns the staging runs against a real model.
