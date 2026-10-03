# Direct Mobile Chat Transport Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the iOS app a second chat transport that talks to the kyaloonAI Worker directly (spec 1), behind one config value, and keep the Railway transport as the default.

**Architecture:** One env value, `EXPO_PUBLIC_CHAT_API_URL`, selects the direct transport for the socket, the history list, and the history get. Pure modules hold the logic: a transport config resolver, an auth coordinator, a direct HTTP client, direct frame parsers, and a new `DirectChatSession` class. The legacy `ChatSession` stays as it is, so a build without the new value behaves as today. `ChatProvider` gets the stable resume cursor, a typed turn failure, and a Retry action.

**Tech Stack:** Expo SDK 58, React Native 0.88, TypeScript strict, `@supabase/supabase-js` 2.117.2, vitest 5 (node environment).

**Spec:** `docs/superpowers/specs/2026-10-03-direct-mobile-chat-connection-design.md`. Context: `docs/superpowers/specs/2026-10-03-direct-mobile-chat-connection-context.md`. Both files are copies of commit `0c55946` on the kyaloonAI branch `rohan/direct-mobile-chat-spec`.

> **Status (2026-10-03):** not started. The Worker side of spec 1 does not exist yet. All socket and HTTP tests use fakes that follow the spec contract.

## Scope

- In scope: the mobile rows of spec 1 section 13, the mobile parts of sections 5, 6, 8, 9, 11 and 16.
- Out of scope: all Worker code, the Railway API, spec 2 (tool execution and the public UI frame contract), and a real-device check. The spec 1 release gate needs a deployed Worker and real iOS staging runs. This plan cannot give that evidence.
- The direct transport stays off in every build until the owner sets `EXPO_PUBLIC_CHAT_API_URL`. The spec says production mobile traffic must not switch before spec 2 is ready.

## Global Constraints

- Strict TypeScript. No `as any`, no `@ts-ignore`, no type shortcuts.
- `npm run typecheck` and `npm test` pass before each commit.
- Add no package. Every new module uses code that is already in `package.json`.
- Never log an access token, a refresh token, an `Authorization` header, a raw frame, or a request body (spec section 16).
- The direct transport never sends `user_id`, `new_user_id`, or a fork field (spec section 5).
- The direct socket offers no subprotocol. The token goes only in the `Authorization: Bearer` header (spec section 6).
- Never fall back to Railway after a direct auth, ownership, or Worker failure (spec section 11).
- The client advances its stable cursor only from `resume_seq` values: the history get, `resume_complete`, and a direct terminal `turn_end` (spec section 8).
- Retry delays use the existing 1, 2 and 5 second steps with jitter. The setup deadline is 15 seconds. The turn inactivity limit stays 180 seconds (spec section 9).
- Renew the socket about 60 seconds before `session_ready.expires_at` (spec section 9).
- Text limit 8,000 UTF-16 code units, 16 text blocks at most, 10 mentions at most, mention id up to 256 characters, label up to 300 characters, 64 KiB per client frame (spec section 10).
- Write docs, commit messages, PR text, and code comments in ASD-STE100 Simplified Technical English. End each commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before each push, scan the diff for secrets.
- Use `git -C /Users/abhaygodara/Documents/Projects/kyaloon-app` for every git command. The branch is `abhay/direct-mobile-chat`. Never commit to `main`.

## Review Focus

1. Two sockets of one session overlap during a planned auth renewal. Expected: frames and close events of the old socket change nothing. Pinned by "ignores frames and the close of a replaced socket" (Task 7).
2. The user signs out or switches account while a token request or a forced refresh is in progress. Expected: the late result opens no socket and fires no callback. Pinned by "opens no socket when the session closes during the token request" (Task 7) and the `wrong_user` tests (Task 2).
3. A reconnect happens in the middle of a streamed text block. Expected: the partial bubble goes away and the replayed full block takes its place, with no duplicate. Pinned by "removes provisional content of the turn above after_seq, then takes the replayed block" (Task 6) and "ends a completed turn after the replay, with no live turn_end, and drops the replayed user row" (Task 7).
4. A pending multiple-choice card is on screen while the socket reconnects. Expected: the card stays mounted, so the draft answer stays. Pinned by "keeps the pending human-input card, so its draft answer stays" (Task 6).
5. The direct route is off (`503`) at app start with a saved last chat. Expected: the app keeps the saved chat id and shows the composer. It forgets the chat only on `404 chat_not_found`. Pinned by "keeps the last chat on a retryable error" (Task 8).

## Contract choices the spec leaves open

The spec is a draft. This plan uses these choices. Each one is easy to change in one module.

| Topic | Choice | Module |
|---|---|---|
| Transport selection | A non-empty `EXPO_PUBLIC_CHAT_API_URL` selects the direct transport for the socket, the list and the get. An invalid value makes chat unavailable. It never selects Railway. | `transport-config.ts` |
| `4429` retry value | The close reason, when it is a whole number of seconds. Else the next step of 1, 2, 5 seconds. | `direct-frames.ts` |
| `failed` turn detail | `resume_complete.turn` has no detail field in the spec. The app shows one generic message. | `DirectChatSession.ts` |
| Replayed user row | The app drops it by the trigger seq (from `turn_begin` or the first echo), else by the existing text echo match. | `DirectChatSession.ts` |
| Idle socket close | An idle session does not reconnect. The next send or preconnect opens a socket. | `DirectChatSession.ts` |
| Retry of a sent turn | The Retry action reuses the turn id. If that id went out on this session before, the app opens a new socket and asks for the turn status. | `DirectChatSession.ts`, `ChatProvider.tsx` |

## File structure

| File | Change | Job |
|---|---|---|
| `src/lib/chat/transport-config.ts` (+ test) | Create | Resolve the transport from the env values. |
| `src/lib/chat/auth-coordinator.ts` (+ test) | Create | One token source for chat HTTP and sockets. One forced refresh at a time. |
| `src/lib/chat/direct-http.ts` (+ test) | Create | `/v1/chat/history`, `/v1/chat/get`, `/v1/chat/access`. Error envelope. One refresh on `401`. |
| `src/lib/chat/stream/direct-frames.ts` (+ test) | Create | Control frame parsers, the socket URL, the resume frame, close classes, the client frame check. |
| `src/lib/chat/stream/DirectChatSession.ts` (+ 3 tests) | Create | The direct socket session. |
| `src/lib/chat/stream/events.ts` | Modify | `seq` on card and activity events. A `rebuild` event. |
| `src/lib/chat/stream/ChatTransportSession.ts` | Modify | Optional `turnId` in a send request. |
| `src/lib/chat/stream/worker-frames.ts` | Modify | Keep the frame `seq` on card and activity events. |
| `src/lib/chat-types.ts` | Modify | `ChatMessage.seq`, `ChatEntry.retryTurn`. |
| `src/lib/chat/reduce-entry.ts` (+ test) | Modify | Row seq on messages, the rebuild step, skip of rows that other turns show. |
| `src/lib/chat/history-decode.ts` (+ test) | Modify | `resumeSeq` and a row `seq` on each decoded message. |
| `src/lib/app-lifecycle.ts` | Create | Foreground and background events from `AppState`. |
| `src/lib/chat-api.ts` | Modify | Choose the transport. Wire Supabase, fetch and `AppState`. |
| `src/components/chat/ChatProvider.tsx` | Modify | Stable cursor, typed failures, the Retry action. |
| `src/components/chat/chat-failure.ts` (+ test) | Create | Pure mapping from a failure to the entry change. |
| `src/components/chat/ChatScreen.tsx` | Modify | The Retry button. |
| `.env.example`, `README.md`, `CLAUDE.md` | Modify | The new env value and the direct close codes. |

---
### Task 1: Transport config and the new env value

**Files:**
- Create: `src/lib/chat/transport-config.ts`
- Test: `src/lib/chat/transport-config.test.ts`
- Modify: `.env.example`, `README.md` (env table), `CLAUDE.md` (env count, chat line)

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type ChatTransportConfig = { kind: 'legacy'; apiBase: string } | { kind: 'direct'; origin: string } | { kind: 'invalid'; reason: string }`
  - `resolveChatTransport(input: { chatApiUrl: string | undefined; apiBase: string; isDev: boolean }): ChatTransportConfig`

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest'
import { resolveChatTransport } from './transport-config'

const API = 'https://api.kyaloon.in/api'

function resolve(chatApiUrl: string | undefined, isDev = false) {
  return resolveChatTransport({ chatApiUrl, apiBase: API, isDev })
}

describe('resolveChatTransport', () => {
  it('keeps the Railway transport when the value is unset or empty', () => {
    expect(resolve(undefined)).toEqual({ kind: 'legacy', apiBase: API })
    expect(resolve('')).toEqual({ kind: 'legacy', apiBase: API })
    expect(resolve('   ')).toEqual({ kind: 'legacy', apiBase: API })
  })

  it('selects the direct transport for an https origin', () => {
    expect(resolve('https://chat.kyaloon.in')).toEqual({ kind: 'direct', origin: 'https://chat.kyaloon.in' })
    expect(resolve('https://chat.kyaloon.in/')).toEqual({ kind: 'direct', origin: 'https://chat.kyaloon.in' })
  })

  it('allows http only in a development build', () => {
    expect(resolve('http://localhost:8787', true)).toEqual({ kind: 'direct', origin: 'http://localhost:8787' })
    expect(resolve('http://localhost:8787', false).kind).toBe('invalid')
  })

  it.each([
    ['not a url', 'chat.kyaloon.in'],
    ['a path', 'https://chat.kyaloon.in/api'],
    ['a chat path', 'https://chat.kyaloon.in/chat'],
    ['a query', 'https://chat.kyaloon.in/?a=1'],
    ['a fragment', 'https://chat.kyaloon.in/#x'],
    ['credentials', 'https://user:pass@chat.kyaloon.in'],
    ['a socket scheme', 'wss://chat.kyaloon.in'],
  ])('makes chat unavailable for %s, and never selects Railway', (_name, value) => {
    const config = resolve(value, true)
    expect(config.kind).toBe('invalid')
  })
})
```

- [ ] **Step 2: Run the test and make sure it fails**

Run: `npx vitest run src/lib/chat/transport-config.test.ts`
Expected: FAIL, because `./transport-config` does not exist.

- [ ] **Step 3: Write the implementation**

```typescript
/**
 * Which server the chat socket and the chat HTTP calls use (spec 1 section 11).
 * One value selects one transport for all three: the socket, the list and the get.
 */
export type ChatTransportConfig =
  | { kind: 'legacy'; apiBase: string }
  | { kind: 'direct'; origin: string }
  | { kind: 'invalid'; reason: string }

export interface ChatTransportInput {
  /** EXPO_PUBLIC_CHAT_API_URL. Empty or unset keeps the Railway transport. */
  chatApiUrl: string | undefined
  /** The resolved EXPO_PUBLIC_API_URL. The legacy transport uses it. */
  apiBase: string
  /** True only in a development build. Only a development build can use http. */
  isDev: boolean
}

function invalid(reason: string): ChatTransportConfig {
  return { kind: 'invalid', reason }
}

/** An invalid value makes chat unavailable. It never selects Railway. */
export function resolveChatTransport(input: ChatTransportInput): ChatTransportConfig {
  const value = input.chatApiUrl?.trim() ?? ''
  if (value.length === 0) return { kind: 'legacy', apiBase: input.apiBase }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    return invalid('EXPO_PUBLIC_CHAT_API_URL is not a URL')
  }
  const secure = url.protocol === 'https:'
  const devHttp = input.isDev && url.protocol === 'http:'
  if (!secure && !devHttp) return invalid('EXPO_PUBLIC_CHAT_API_URL must use https')
  if (url.username.length > 0 || url.password.length > 0) {
    return invalid('EXPO_PUBLIC_CHAT_API_URL must not hold credentials')
  }
  if (url.pathname !== '/' || url.search.length > 0 || url.hash.length > 0) {
    return invalid('EXPO_PUBLIC_CHAT_API_URL must be an origin with no path, query or fragment')
  }
  return { kind: 'direct', origin: url.origin }
}
```

- [ ] **Step 4: Run the test and make sure it passes**

Run: `npx vitest run src/lib/chat/transport-config.test.ts`
Expected: PASS (5 tests, 7 cases in the table).

- [ ] **Step 5: Document the env value**

In `.env.example`, change "The app reads only the 6 names below." to "The app reads only the 7 names below." Add at the end:

```text
# Direct chat (spec 1): the HTTPS origin of the kyaloonAI Worker, with no path.
# When set, the chat socket and the chat history calls go to this origin, not to EXPO_PUBLIC_API_URL.
# Leave it empty until the owner turns on the direct route.
EXPO_PUBLIC_CHAT_API_URL=
```

In `README.md`, add this row to the env table, after `EXPO_PUBLIC_API_URL`:

```text
| EXPO_PUBLIC_CHAT_API_URL | Direct chat: HTTPS origin of the kyaloonAI Worker, with no path. When set, the chat calls skip the RealDose API. | not set | not set |
```

In `CLAUDE.md`, change "The app reads only 6 env names." to "The app reads only 7 env names." After the `- Chat:` line, add:

```text
- Direct chat (spec 1, off by default): when `EXPO_PUBLIC_CHAT_API_URL` is set, the socket and the chat history calls go to the kyaloonAI Worker. The token goes in the `Authorization` header. Spec: `docs/superpowers/specs/2026-10-03-direct-mobile-chat-connection-design.md`.
```

- [ ] **Step 6: Typecheck, test, commit**

Run: `npm run typecheck && npm test`
Expected: both pass.

```bash
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app add src/lib/chat/transport-config.ts src/lib/chat/transport-config.test.ts .env.example README.md CLAUDE.md
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app commit -m "Add the chat transport config for the direct Worker route (spec 1 section 11)."
```

---

### Task 2: Auth coordinator

**Files:**
- Create: `src/lib/chat/auth-coordinator.ts`
- Test: `src/lib/chat/auth-coordinator.test.ts`

**Interfaces:**
- Consumes: nothing. Task 10 gives it a Supabase `AuthSource`.
- Produces:
  - `interface AuthSessionSnapshot { userId: string; accessToken: string; expiresAt: number /* Unix seconds */ }`
  - `type AuthSourceResult = { kind: 'session'; session: AuthSessionSnapshot } | { kind: 'signed_out' } | { kind: 'unavailable' }`
  - `interface AuthSource { getSession(): Promise<AuthSourceResult>; refreshSession(): Promise<AuthSourceResult> }`
  - `type ChatTokenResult = { kind: 'token'; token: string; expiresAt: number } | { kind: 'signed_out' } | { kind: 'wrong_user' } | { kind: 'unavailable' }`
  - `interface ChatAuth { token(userId: string): Promise<ChatTokenResult>; forceRefresh(userId: string): Promise<ChatTokenResult> }`
  - `const TOKEN_MIN_VALID_MS = 60_000`
  - `createChatAuth(source: AuthSource, now?: () => number): ChatAuth`

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it, vi } from 'vitest'
import { createChatAuth, type AuthSource, type AuthSourceResult } from './auth-coordinator'

const NOW = 1_800_000_000_000

function session(userId: string, token: string, secondsLeft: number): AuthSourceResult {
  return { kind: 'session', session: { userId, accessToken: token, expiresAt: NOW / 1000 + secondsLeft } }
}

function source(current: AuthSourceResult, refreshed: AuthSourceResult = current) {
  const getSession = vi.fn(async () => current)
  const refreshSession = vi.fn(async () => refreshed)
  const value: AuthSource = { getSession, refreshSession }
  return { value, getSession, refreshSession }
}

describe('createChatAuth', () => {
  it('gives the current token when it stays valid for 60 seconds or more', async () => {
    const s = source(session('u1', 'jwt-a', 60))
    const auth = createChatAuth(s.value, () => NOW)
    expect(await auth.token('u1')).toEqual({ kind: 'token', token: 'jwt-a', expiresAt: NOW / 1000 + 60 })
    expect(s.refreshSession).not.toHaveBeenCalled()
  })

  it('refreshes first when the token expires within 60 seconds', async () => {
    const s = source(session('u1', 'jwt-old', 59), session('u1', 'jwt-new', 3600))
    const auth = createChatAuth(s.value, () => NOW)
    expect(await auth.token('u1')).toMatchObject({ kind: 'token', token: 'jwt-new' })
    expect(s.refreshSession).toHaveBeenCalledOnce()
  })

  it('gives a short-lived refreshed token and does not refresh again', async () => {
    const s = source(session('u1', 'jwt-old', 10), session('u1', 'jwt-short', 30))
    const auth = createChatAuth(s.value, () => NOW)
    expect(await auth.token('u1')).toMatchObject({ kind: 'token', token: 'jwt-short' })
    expect(s.refreshSession).toHaveBeenCalledOnce()
  })

  it('shares one forced refresh between concurrent callers', async () => {
    let finish: (value: AuthSourceResult) => void = () => {}
    const refreshSession = vi.fn(() => new Promise<AuthSourceResult>(resolve => { finish = resolve }))
    const auth = createChatAuth({ getSession: async () => session('u1', 'a', 3600), refreshSession }, () => NOW)
    const calls = [auth.forceRefresh('u1'), auth.forceRefresh('u1'), auth.forceRefresh('u1')]
    finish(session('u1', 'jwt-shared', 3600))
    const results = await Promise.all(calls)
    expect(refreshSession).toHaveBeenCalledOnce()
    expect(results.every(result => result.kind === 'token' && result.token === 'jwt-shared')).toBe(true)
  })

  it('starts a new forced refresh after the previous one ends', async () => {
    const s = source(session('u1', 'a', 3600), session('u1', 'b', 3600))
    const auth = createChatAuth(s.value, () => NOW)
    await auth.forceRefresh('u1')
    await auth.forceRefresh('u1')
    expect(s.refreshSession).toHaveBeenCalledTimes(2)
  })

  it('reports wrong_user when the session belongs to another account', async () => {
    const s = source(session('u2', 'jwt-b', 3600))
    const auth = createChatAuth(s.value, () => NOW)
    expect(await auth.token('u1')).toEqual({ kind: 'wrong_user' })
    expect(await auth.forceRefresh('u1')).toEqual({ kind: 'wrong_user' })
  })

  it('passes signed_out and unavailable through, and maps a thrown error to unavailable', async () => {
    expect(await createChatAuth(source({ kind: 'signed_out' }).value).token('u1')).toEqual({ kind: 'signed_out' })
    expect(await createChatAuth(source({ kind: 'unavailable' }).value).token('u1')).toEqual({ kind: 'unavailable' })
    const throwing: AuthSource = {
      getSession: async () => { throw new Error('offline') },
      refreshSession: async () => { throw new Error('offline') },
    }
    expect(await createChatAuth(throwing).token('u1')).toEqual({ kind: 'unavailable' })
    expect(await createChatAuth(throwing).forceRefresh('u1')).toEqual({ kind: 'unavailable' })
  })
})
```

- [ ] **Step 2: Run the test and make sure it fails**

Run: `npx vitest run src/lib/chat/auth-coordinator.test.ts`
Expected: FAIL, because `./auth-coordinator` does not exist.

- [ ] **Step 3: Write the implementation**

```typescript
/**
 * One token source for every chat HTTP call and every chat socket (spec 1 section 9).
 * A forced refresh runs once at a time. Callers that come while it runs get the same result,
 * so they do not all rotate the same refresh token.
 */

export interface AuthSessionSnapshot {
  userId: string
  accessToken: string
  /** Unix seconds. */
  expiresAt: number
}

export type AuthSourceResult =
  | { kind: 'session'; session: AuthSessionSnapshot }
  | { kind: 'signed_out' }
  | { kind: 'unavailable' }

export interface AuthSource {
  /** The current session. Supabase refreshes it first when it expires within 90 seconds. */
  getSession(): Promise<AuthSourceResult>
  /** A new access token from the refresh token. */
  refreshSession(): Promise<AuthSourceResult>
}

export type ChatTokenResult =
  | { kind: 'token'; token: string; expiresAt: number }
  | { kind: 'signed_out' }
  | { kind: 'wrong_user' }
  | { kind: 'unavailable' }

export interface ChatAuth {
  /** A token for this user that stays valid for 60 seconds or more, when the server issues one. */
  token(userId: string): Promise<ChatTokenResult>
  /** One forced refresh at a time. */
  forceRefresh(userId: string): Promise<ChatTokenResult>
}

export const TOKEN_MIN_VALID_MS = 60_000

async function safely(read: () => Promise<AuthSourceResult>): Promise<AuthSourceResult> {
  try {
    return await read()
  } catch {
    return { kind: 'unavailable' }
  }
}

/** A session of another account is never used. The caller stops, because the account changed. */
function forUser(result: AuthSourceResult, userId: string): ChatTokenResult {
  if (result.kind !== 'session') return result
  if (result.session.userId !== userId) return { kind: 'wrong_user' }
  return { kind: 'token', token: result.session.accessToken, expiresAt: result.session.expiresAt }
}

export function createChatAuth(source: AuthSource, now: () => number = Date.now): ChatAuth {
  let refreshing: Promise<AuthSourceResult> | null = null

  const forceRefresh = async (userId: string): Promise<ChatTokenResult> => {
    if (!refreshing) {
      refreshing = safely(() => source.refreshSession()).finally(() => { refreshing = null })
    }
    return forUser(await refreshing, userId)
  }

  return {
    async token(userId) {
      const current = forUser(await safely(() => source.getSession()), userId)
      if (current.kind !== 'token') return current
      if (current.expiresAt * 1000 - now() >= TOKEN_MIN_VALID_MS) return current
      // A short-lived refreshed token is still the newest token. Do not refresh in a loop.
      return forceRefresh(userId)
    },
    forceRefresh,
  }
}
```

- [ ] **Step 4: Run the test and make sure it passes**

Run: `npx vitest run src/lib/chat/auth-coordinator.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Typecheck, test, commit**

Run: `npm run typecheck && npm test`

```bash
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app add src/lib/chat/auth-coordinator.ts src/lib/chat/auth-coordinator.test.ts
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app commit -m "Add one shared token source for chat HTTP and sockets (spec 1 section 9)."
```

---

### Task 3: Direct HTTP client

**Files:**
- Create: `src/lib/chat/direct-http.ts`
- Test: `src/lib/chat/direct-http.test.ts`

**Interfaces:**
- Consumes: `ChatAuth` (Task 2). `ChatHistoryMessage` from `src/lib/chat/history-decode.ts`. `HistoryResponse`, `ChatMetadata` from `src/lib/chat-types.ts`.
- Produces:
  - `class ChatHttpError extends Error { status: number; code: string; retryable: boolean; retryAfterMs: number | null }` (`status` 0 means no HTTP response)
  - `interface DirectHistoryEnvelope { version: number; resume_seq: number; messages: ChatHistoryMessage[] }`
  - `type AccessCheck = { kind: 'ok' } | { kind: 'auth' } | { kind: 'unavailable' } | { kind: 'throttled'; retryAfterMs: number | null } | { kind: 'retry' }`
  - `type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<Response>`
  - `interface DirectChatHttp { history(userId: string): Promise<HistoryResponse>; get(userId: string, chatId: string): Promise<DirectHistoryEnvelope>; access(chatId: string, token: string): Promise<AccessCheck> }`
  - `createDirectChatHttp(deps: { origin: string; auth: ChatAuth; fetch: FetchLike; onAuthFailed?: () => void }): DirectChatHttp`

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it, vi } from 'vitest'
import type { ChatAuth, ChatTokenResult } from './auth-coordinator'
import { ChatHttpError, createDirectChatHttp, type FetchLike } from './direct-http'

const ORIGIN = 'https://chat.example.com'
const CHAT = '11111111-1111-4111-8111-111111111111'

interface Call { url: string; method: string; headers: Record<string, string>; body?: string }

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

function setup(responses: Array<Response | Error>, tokens: ChatTokenResult[] = [{ kind: 'token', token: 'jwt-1', expiresAt: 0 }]) {
  const calls: Call[] = []
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, ...init })
    const next = responses.shift()
    if (!next) throw new Error('no response left')
    if (next instanceof Error) throw next
    return next
  }
  const token = vi.fn(async () => tokens[0] ?? { kind: 'signed_out' as const })
  const forceRefresh = vi.fn(async (): Promise<ChatTokenResult> => ({ kind: 'token', token: 'jwt-2', expiresAt: 0 }))
  const auth: ChatAuth = { token, forceRefresh }
  const onAuthFailed = vi.fn()
  const http = createDirectChatHttp({ origin: ORIGIN, auth, fetch, onAuthFailed })
  return { http, calls, token, forceRefresh, onAuthFailed }
}

async function failure(promise: Promise<unknown>): Promise<ChatHttpError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof ChatHttpError) return error
    throw error
  }
  throw new Error('expected a ChatHttpError')
}

describe('direct chat HTTP', () => {
  it('reads the list with a bearer token and sends no user id', async () => {
    const row = { chat_id: CHAT, user_id: 'u1', version: 0, title: null, created_at: '2026-10-03T00:00:00.000Z', updated_at: '2026-10-03T00:00:00.000Z' }
    const t = setup([json(200, { conversations: [row] })])
    expect(await t.http.history('u1')).toEqual({ conversations: [row] })
    expect(t.calls[0]).toMatchObject({ url: `${ORIGIN}/v1/chat/history`, method: 'GET' })
    expect(t.calls[0]?.headers.Authorization).toBe('Bearer jwt-1')
    expect(t.calls[0]?.url).not.toContain('user_id')
  })

  it('gets a chat with only chat_id in the body and returns resume_seq', async () => {
    const messages = [{ role: 'user', seq: 1, content: [{ type: 'text', text: 'hi' }] }]
    const t = setup([json(200, { version: 3, resume_seq: 1, messages })])
    expect(await t.http.get('u1', CHAT)).toEqual({ version: 3, resume_seq: 1, messages })
    expect(t.calls[0]).toMatchObject({ url: `${ORIGIN}/v1/chat/get`, method: 'POST' })
    expect(JSON.parse(t.calls[0]?.body ?? '')).toEqual({ chat_id: CHAT })
  })

  it('rejects a get response without a valid resume_seq', async () => {
    const t = setup([json(200, { version: 3, messages: [] })])
    expect((await failure(t.http.get('u1', CHAT))).code).toBe('bad_response')
  })

  it('refreshes once after a 401 and retries with the new token', async () => {
    const t = setup([json(401, { error: { code: 'auth_expired', message: 'x', retryable: true } }), json(200, { conversations: [] })])
    expect(await t.http.history('u1')).toEqual({ conversations: [] })
    expect(t.forceRefresh).toHaveBeenCalledOnce()
    expect(t.calls[1]?.headers.Authorization).toBe('Bearer jwt-2')
    expect(t.onAuthFailed).not.toHaveBeenCalled()
  })

  it('shows sign-in after a second 401', async () => {
    const t = setup([json(401, {}), json(401, { error: { code: 'auth_invalid', message: 'x', retryable: false } })])
    const error = await failure(t.http.history('u1'))
    expect({ status: error.status, retryable: error.retryable }).toEqual({ status: 401, retryable: false })
    expect(t.onAuthFailed).toHaveBeenCalledOnce()
  })

  it('shows sign-in and sends nothing when no session is left', async () => {
    const t = setup([], [{ kind: 'signed_out' }])
    expect((await failure(t.http.history('u1'))).status).toBe(401)
    expect(t.calls).toHaveLength(0)
    expect(t.onAuthFailed).toHaveBeenCalledOnce()
  })

  it('reads the error envelope of a 404', async () => {
    const t = setup([json(404, { error: { code: 'chat_not_found', message: 'x', retryable: false }, request_id: 'r1' })])
    const error = await failure(t.http.get('u1', CHAT))
    expect({ status: error.status, code: error.code, retryable: error.retryable }).toEqual({ status: 404, code: 'chat_not_found', retryable: false })
  })

  it('keeps the Retry-After value of a 429', async () => {
    const t = setup([json(429, { error: { code: 'rate_limited', message: 'x', retryable: true } }, { 'Retry-After': '7' })])
    const error = await failure(t.http.history('u1'))
    expect({ code: error.code, retryable: error.retryable, retryAfterMs: error.retryAfterMs }).toEqual({ code: 'rate_limited', retryable: true, retryAfterMs: 7000 })
  })

  it('treats a 503 and a network failure as retryable, not as a logout', async () => {
    const t = setup([json(503, { error: { code: 'direct_disabled', message: 'x', retryable: true } }), new TypeError('Network request failed')])
    expect((await failure(t.http.history('u1'))).retryable).toBe(true)
    const offline = await failure(t.http.history('u1'))
    expect({ status: offline.status, code: offline.code, retryable: offline.retryable }).toEqual({ status: 0, code: 'network_error', retryable: true })
    expect(t.onAuthFailed).not.toHaveBeenCalled()
  })

  it('maps the access check without a refresh', async () => {
    const t = setup([
      json(200, { ok: true }),
      json(401, {}),
      json(404, { error: { code: 'chat_not_found', message: 'x', retryable: false } }),
      json(429, {}, { 'Retry-After': '3' }),
      json(503, {}),
      new TypeError('Network request failed'),
    ])
    const results = []
    for (let i = 0; i < 6; i++) results.push(await t.http.access(CHAT, 'jwt-now'))
    expect(results).toEqual([
      { kind: 'ok' },
      { kind: 'auth' },
      { kind: 'unavailable' },
      { kind: 'throttled', retryAfterMs: 3000 },
      { kind: 'retry' },
      { kind: 'retry' },
    ])
    expect(t.calls[0]?.url).toBe(`${ORIGIN}/v1/chat/access?chat_id=${CHAT}`)
    expect(t.calls[0]?.headers.Authorization).toBe('Bearer jwt-now')
    expect(t.forceRefresh).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Run the test and make sure it fails**

Run: `npx vitest run src/lib/chat/direct-http.test.ts`
Expected: FAIL, because `./direct-http` does not exist.

- [ ] **Step 3: Write the implementation**

```typescript
import type { ChatMetadata, HistoryResponse } from '../chat-types'
import type { ChatAuth, ChatTokenResult } from './auth-coordinator'
import type { ChatHistoryMessage } from './history-decode'

/** Spec 1 section 5. Status 0 means that no HTTP response came back. */
export class ChatHttpError extends Error {
  readonly status: number
  readonly code: string
  readonly retryable: boolean
  readonly retryAfterMs: number | null

  constructor(status: number, code: string, retryable: boolean, retryAfterMs: number | null = null) {
    super(`Chat API error: ${status} ${code}`)
    this.name = 'ChatHttpError'
    this.status = status
    this.code = code
    this.retryable = retryable
    this.retryAfterMs = retryAfterMs
  }
}

export interface DirectHistoryEnvelope {
  version: number
  /** All public content at or below this seq is settled (spec 1 section 8). */
  resume_seq: number
  messages: ChatHistoryMessage[]
}

export type AccessCheck =
  | { kind: 'ok' }
  | { kind: 'auth' }
  | { kind: 'unavailable' }
  | { kind: 'throttled'; retryAfterMs: number | null }
  | { kind: 'retry' }

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<Response>

export interface DirectChatHttpDeps {
  origin: string
  auth: ChatAuth
  fetch: FetchLike
  /** Called when no session is left, or a refreshed token is also rejected. The app shows sign-in. */
  onAuthFailed?: () => void
}

export interface DirectChatHttp {
  history(userId: string): Promise<HistoryResponse>
  get(userId: string, chatId: string): Promise<DirectHistoryEnvelope>
  /** Diagnose a failed socket upgrade. Uses the given token. Does not refresh it (spec 1 section 9). */
  access(chatId: string, token: string): Promise<AccessCheck>
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504])

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isSeq(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function retryAfterMs(res: Response): number | null {
  const value = res.headers.get('Retry-After')
  return value && /^\d+$/.test(value.trim()) ? Number(value.trim()) * 1000 : null
}

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text().catch(() => '')
  if (text.length === 0) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

async function httpError(res: Response): Promise<ChatHttpError> {
  const body = await readBody(res)
  const envelope = isRecord(body) && isRecord(body.error) ? body.error : null
  const code = typeof envelope?.code === 'string' ? envelope.code : `http_${res.status}`
  const retryable = typeof envelope?.retryable === 'boolean' ? envelope.retryable : RETRYABLE_STATUS.has(res.status)
  return new ChatHttpError(res.status, code, retryable, retryAfterMs(res))
}

function toMetadata(item: unknown): ChatMetadata[] {
  if (!isRecord(item) || typeof item.chat_id !== 'string') return []
  return [{
    chat_id: item.chat_id,
    user_id: typeof item.user_id === 'string' ? item.user_id : '',
    version: typeof item.version === 'number' ? item.version : 0,
    title: typeof item.title === 'string' ? item.title : null,
    created_at: typeof item.created_at === 'string' ? item.created_at : '',
    updated_at: typeof item.updated_at === 'string' ? item.updated_at : '',
  }]
}

function toMessages(value: unknown[]): ChatHistoryMessage[] {
  return value.flatMap(item => {
    if (!isRecord(item) || (item.role !== 'user' && item.role !== 'assistant') || !Array.isArray(item.content)) return []
    const message: ChatHistoryMessage = { role: item.role, content: item.content as ChatHistoryMessage['content'] }
    if (isSeq(item.seq)) message.seq = item.seq
    return [message]
  })
}

export function createDirectChatHttp(deps: DirectChatHttpDeps): DirectChatHttp {
  const requireToken = (result: ChatTokenResult): string => {
    if (result.kind === 'token') return result.token
    if (result.kind === 'signed_out') {
      deps.onAuthFailed?.()
      throw new ChatHttpError(401, 'auth_failed', false)
    }
    if (result.kind === 'wrong_user') throw new ChatHttpError(401, 'wrong_user', false)
    throw new ChatHttpError(0, 'auth_unavailable', true)
  }

  const send = async (method: 'GET' | 'POST', path: string, token: string, body?: unknown): Promise<Response> => {
    const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${token}` }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    try {
      return await deps.fetch(`${deps.origin}${path}`, {
        method,
        headers,
        ...(body !== undefined && { body: JSON.stringify(body) }),
      })
    } catch {
      throw new ChatHttpError(0, 'network_error', true)
    }
  }

  /** One forced refresh after a 401. A second 401 shows sign-in. */
  const call = async (userId: string, method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> => {
    let token = requireToken(await deps.auth.token(userId))
    let res = await send(method, path, token, body)
    if (res.status === 401) {
      token = requireToken(await deps.auth.forceRefresh(userId))
      res = await send(method, path, token, body)
      if (res.status === 401) {
        deps.onAuthFailed?.()
        const error = await httpError(res)
        throw new ChatHttpError(401, error.code, false)
      }
    }
    if (!res.ok) throw await httpError(res)
    const parsed = await readBody(res)
    if (parsed === undefined) throw new ChatHttpError(res.status, 'bad_response', true)
    return parsed
  }

  return {
    async history(userId) {
      const body = await call(userId, 'GET', '/v1/chat/history')
      if (!isRecord(body) || !Array.isArray(body.conversations)) throw new ChatHttpError(200, 'bad_response', true)
      return { conversations: body.conversations.flatMap(toMetadata) }
    },

    async get(userId, chatId) {
      const body = await call(userId, 'POST', '/v1/chat/get', { chat_id: chatId })
      if (!isRecord(body) || !isSeq(body.version) || !isSeq(body.resume_seq) || !Array.isArray(body.messages)) {
        throw new ChatHttpError(200, 'bad_response', true)
      }
      return { version: body.version, resume_seq: body.resume_seq, messages: toMessages(body.messages) }
    },

    async access(chatId, token) {
      let res: Response
      try {
        res = await send('GET', `/v1/chat/access?chat_id=${encodeURIComponent(chatId)}`, token)
      } catch {
        return { kind: 'retry' }
      }
      if (res.ok) return { kind: 'ok' }
      if (res.status === 401) return { kind: 'auth' }
      if (res.status === 403 || res.status === 404) return { kind: 'unavailable' }
      if (res.status === 429) return { kind: 'throttled', retryAfterMs: retryAfterMs(res) }
      return { kind: 'retry' }
    },
  }
}
```

- [ ] **Step 4: Run the test and make sure it passes**

Run: `npx vitest run src/lib/chat/direct-http.test.ts`
Expected: PASS (10 tests).

- [ ] **Step 5: Typecheck, test, commit**

Run: `npm run typecheck && npm test`

```bash
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app add src/lib/chat/direct-http.ts src/lib/chat/direct-http.test.ts
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app commit -m "Add the direct chat HTTP client: list, get, access check (spec 1 section 5)."
```

---

### Task 4: History decode gives the stable cursor and row seqs

**Files:**
- Modify: `src/lib/chat-types.ts` (`ChatMessage.seq`)
- Modify: `src/lib/chat/history-decode.ts`
- Test: `src/lib/chat/history-decode.test.ts` (add a `describe` block)

**Interfaces:**
- Consumes: nothing new.
- Produces:
  - `ChatMessage.seq?: number`: the seq of the stored row that holds this message. Local messages have none until the server tells the app.
  - `ChatHistoryEnvelope.resume_seq?: number`
  - `decodeChatHistory(env): { version: number; resumeSeq: number; messages: ChatMessage[] }`. `resumeSeq` is `env.resume_seq` when it is a whole number of 0 or more, else `env.version`.

- [ ] **Step 1: Write the failing test**

Add to `src/lib/chat/history-decode.test.ts`:

```typescript
describe('stable cursor and row seqs', () => {
  it('uses resume_seq as the resume cursor and keeps version', () => {
    const decoded = decodeChatHistory({ version: 9, resume_seq: 5, messages: [] })
    expect({ version: decoded.version, resumeSeq: decoded.resumeSeq }).toEqual({ version: 9, resumeSeq: 5 })
  })

  it('falls back to version when resume_seq is absent or not valid', () => {
    expect(decodeChatHistory({ version: 9, messages: [] }).resumeSeq).toBe(9)
    expect(decodeChatHistory({ version: 9, resume_seq: -1, messages: [] }).resumeSeq).toBe(9)
  })

  it('tags each decoded message with the seq of its row', () => {
    const decoded = decodeChatHistory({
      version: 2,
      messages: [
        { role: 'user', seq: 1, content: [{ type: 'text', text: 'best whey?' }] },
        {
          role: 'assistant',
          seq: 2,
          content: [
            { type: 'agent_activity', tool_use_id: 'a1', name: 'lookup', label: 'Looking up', status: 'complete' },
            { type: 'text', text: 'Here is one.' },
            { type: 'tool_use', id: 't1', name: 'render_products', input: { products: [] } },
          ],
        },
      ],
    })
    expect(decoded.messages.map(message => [message.role, message.seq])).toEqual([
      ['user', 1],
      ['agent_steps', 2],
      ['assistant', 2],
      ['tool_use', 2],
    ])
  })
})
```

- [ ] **Step 2: Run the test and make sure it fails**

Run: `npx vitest run src/lib/chat/history-decode.test.ts`
Expected: FAIL. `resume_seq` is not a known envelope field, `resumeSeq` is undefined, and the messages have no seq.

- [ ] **Step 3: Add the seq to the message type**

In `src/lib/chat-types.ts`, inside `interface ChatMessage`, after `turn_id?: string`, add:

```typescript
  /** Seq of the stored row that holds this message. A local message has none until the server echoes it. */
  seq?: number
```

- [ ] **Step 4: Change the decoder**

In `src/lib/chat/history-decode.ts`:

1. In `interface ChatHistoryEnvelope`, after `version: number`, add:

```typescript
  /** Direct route only: all public content at or below this seq is settled (spec 1 section 8). */
  resume_seq?: number
```

2. Change `renderToolToChatMessage` so that it takes the row seq:

```typescript
export function renderToolToChatMessage(
  toolName: string,
  input: Record<string, unknown>,
  seq?: number,
): ChatMessage {
  const tool_type = RENDER_TOOL_MAP[toolName] ?? toolName
  return {
    id: decodedId(),
    role: 'tool_use',
    content: { tool_type, ...input } as unknown as ToolUseContent,
    status: 'sent',
    created_at: new Date().toISOString(),
    ...(seq !== undefined && { seq }),
  }
}
```

3. In `decodeChatHistory`, change the return type to `{ version: number; resumeSeq: number; messages: ChatMessage[] }`. Inside the message loop, after `if (!Array.isArray(msg.content)) continue`, add:

```typescript
    const rowSeq = typeof msg.seq === 'number' ? msg.seq : undefined
    const seqField = rowSeq !== undefined ? { seq: rowSeq } : {}
```

4. Add `...seqField` to each message object that the loop makes: the text `row`, the reasoning message, the multiple-choice message, and the `agent_steps` message. Pass `rowSeq` to `renderToolToChatMessage(block.name, input, rowSeq)`.

5. Replace `return { version: env.version, messages }` with:

```typescript
  const resumeSeq = typeof env.resume_seq === 'number' && Number.isInteger(env.resume_seq) && env.resume_seq >= 0
    ? env.resume_seq
    : env.version
  return { version: env.version, resumeSeq, messages }
```

- [ ] **Step 5: Run the tests and make sure they pass**

Run: `npx vitest run src/lib/chat/history-decode.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 6: Typecheck, test, commit**

Run: `npm run typecheck && npm test`
Expected: both pass. `ChatProvider` still reads `decoded.version`. Task 10 moves it to `decoded.resumeSeq`.

```bash
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app add src/lib/chat-types.ts src/lib/chat/history-decode.ts src/lib/chat/history-decode.test.ts
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app commit -m "Decode the stable resume cursor and the row seq of each history message (spec 1 section 8)."
```

---

### Task 5: Direct frame helpers

**Files:**
- Create: `src/lib/chat/stream/direct-frames.ts`
- Test: `src/lib/chat/stream/direct-frames.test.ts`

**Interfaces:**
- Consumes: `WorkerTurnFrame` from `worker-frames.ts`. `MAX_MENTIONS`, `MESSAGE_TOO_LONG`, `TOO_MANY_MENTIONS` from `src/lib/mentions/rules.ts`.
- Produces:
  - `const DIRECT_PROTOCOL = 1`
  - `interface SessionReadyFrame { type: 'session_ready'; protocol: 1; connection_id: string; expires_at: number }`
  - `interface ResumeBeginFrame { type: 'resume_begin'; after_seq: number }`
  - `type DirectTurnStatus = 'not_found' | 'pending' | 'running' | 'waiting_input' | 'completed' | 'failed'`
  - `interface ResumeCompleteFrame { type: 'resume_complete'; replayed_through: number; resume_seq: number; turn: { turn_id: string; status: DirectTurnStatus } | null }`
  - `interface DirectResumeFrame { type: 'resume'; last_seq: number; turn_id?: string }`
  - `parseSessionReady(raw: Record<string, unknown>): SessionReadyFrame | null`
  - `parseResumeBegin(raw: Record<string, unknown>): ResumeBeginFrame | null`
  - `parseResumeComplete(raw: Record<string, unknown>): ResumeCompleteFrame | null`
  - `terminalResumeSeq(raw: Record<string, unknown>): number | null`
  - `buildDirectChatWsUrl(origin: string, chatId: string): string`
  - `buildDirectResumeFrame(lastSeq: number, turnId: string | null): DirectResumeFrame`
  - `type DirectCloseAction = { kind: 'auth' } | { kind: 'unavailable' } | { kind: 'throttled'; retryAfterMs: number | null } | { kind: 'invalid' } | { kind: 'transient' }`
  - `classifyDirectClose(code: number | undefined, reason: string | undefined): DirectCloseAction`
  - `checkDirectClientFrame(frame: WorkerTurnFrame): string | null` (a safe message, or null when the frame is valid)

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest'
import { MESSAGE_TOO_LONG, TOO_MANY_MENTIONS } from '../../mentions/rules'
import {
  buildDirectChatWsUrl,
  buildDirectResumeFrame,
  checkDirectClientFrame,
  classifyDirectClose,
  parseResumeBegin,
  parseResumeComplete,
  parseSessionReady,
  terminalResumeSeq,
} from './direct-frames'
import type { WorkerContentBlock, WorkerTurnFrame } from './worker-frames'

const CHAT = '11111111-1111-4111-8111-111111111111'

function userMsg(content: WorkerContentBlock[]): WorkerTurnFrame {
  return { type: 'user_msg', turn_id: 't1', content }
}

describe('direct control frames', () => {
  it('parses session_ready and rejects another protocol or a bad field', () => {
    const ready = { type: 'session_ready', protocol: 1, connection_id: 'c1', expires_at: 1_791_000_000 }
    expect(parseSessionReady(ready)).toEqual(ready)
    expect(parseSessionReady({ ...ready, protocol: 2 })).toBeNull()
    expect(parseSessionReady({ ...ready, connection_id: '' })).toBeNull()
    expect(parseSessionReady({ ...ready, expires_at: 1.5 })).toBeNull()
  })

  it('parses resume_begin', () => {
    expect(parseResumeBegin({ type: 'resume_begin', after_seq: 4 })).toEqual({ type: 'resume_begin', after_seq: 4 })
    expect(parseResumeBegin({ type: 'resume_begin', after_seq: -1 })).toBeNull()
  })

  it('parses resume_complete with and without a turn', () => {
    const base = { type: 'resume_complete', replayed_through: 48, resume_seq: 42 }
    expect(parseResumeComplete({ ...base, turn: null })).toEqual({ ...base, turn: null })
    expect(parseResumeComplete({ ...base, turn: { turn_id: 't1', status: 'running' } }))
      .toEqual({ ...base, turn: { turn_id: 't1', status: 'running' } })
    expect(parseResumeComplete({ ...base, turn: { turn_id: 't1', status: 'lost' } })).toBeNull()
    expect(parseResumeComplete({ type: 'resume_complete', replayed_through: 48, turn: null })).toBeNull()
  })

  it('reads resume_seq from a direct terminal turn_end', () => {
    expect(terminalResumeSeq({ type: 'turn_end', turn_id: 't1', seq: 9, resume_seq: 9 })).toBe(9)
    expect(terminalResumeSeq({ type: 'turn_end', turn_id: 't1', seq: 9 })).toBeNull()
  })
})

describe('direct socket URL and resume frame', () => {
  it('builds a wss URL with only chat_id', () => {
    expect(buildDirectChatWsUrl('https://chat.example.com', CHAT)).toBe(`wss://chat.example.com/v1/chat/ws?chat_id=${CHAT}`)
    expect(buildDirectChatWsUrl('http://localhost:8787', CHAT)).toBe(`ws://localhost:8787/v1/chat/ws?chat_id=${CHAT}`)
  })

  it('adds turn_id only when a turn is open', () => {
    expect(buildDirectResumeFrame(42, null)).toEqual({ type: 'resume', last_seq: 42 })
    expect(buildDirectResumeFrame(42, 't1')).toEqual({ type: 'resume', last_seq: 42, turn_id: 't1' })
  })
})

describe('classifyDirectClose', () => {
  it.each([
    [4401, '', { kind: 'auth' }],
    [4403, '', { kind: 'unavailable' }],
    [4429, '12', { kind: 'throttled', retryAfterMs: 12_000 }],
    [4429, 'busy', { kind: 'throttled', retryAfterMs: null }],
    [1008, '', { kind: 'invalid' }],
    [1009, '', { kind: 'invalid' }],
    [1006, '', { kind: 'transient' }],
    [1011, '', { kind: 'transient' }],
    [1012, '', { kind: 'transient' }],
    [1000, '', { kind: 'transient' }],
  ])('code %i reason %j gives %j', (code, reason, action) => {
    expect(classifyDirectClose(code, reason)).toEqual(action)
  })

  it('treats a close with no code as transient', () => {
    expect(classifyDirectClose(undefined, undefined)).toEqual({ kind: 'transient' })
  })
})

describe('checkDirectClientFrame (spec 1 section 10)', () => {
  const whey = { id: 'p1', type: 'product' as const, label: 'Whey' }

  it('accepts text with one mentions block', () => {
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'Hi @Whey' }, { type: 'mentions', v: 1, items: [whey] }]))).toBeNull()
  })

  it('accepts 8,000 characters and refuses 8,001', () => {
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'a'.repeat(8000) }]))).toBeNull()
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'a'.repeat(8001) }]))).toBe(MESSAGE_TOO_LONG)
  })

  it('refuses a message with only white space, or with no text', () => {
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: '  \n ' }]))).not.toBeNull()
    expect(checkDirectClientFrame(userMsg([{ type: 'mentions', v: 1, items: [whey] }]))).not.toBeNull()
  })

  it('refuses 17 text blocks', () => {
    const blocks = Array.from({ length: 17 }, (): WorkerContentBlock => ({ type: 'text', text: 'x' }))
    expect(checkDirectClientFrame(userMsg(blocks))).not.toBeNull()
  })

  it('refuses 11 mentions, a long label, a long id, and two mentions blocks', () => {
    const many = Array.from({ length: 11 }, (_, index) => ({ id: `p${index}`, type: 'product' as const, label: `P${index}` }))
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'x' }, { type: 'mentions', v: 1, items: many }]))).toBe(TOO_MANY_MENTIONS)
    const longLabel = { ...whey, label: 'L'.repeat(301) }
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'x' }, { type: 'mentions', v: 1, items: [longLabel] }]))).not.toBeNull()
    const longId = { ...whey, id: 'i'.repeat(257) }
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'x' }, { type: 'mentions', v: 1, items: [longId] }]))).not.toBeNull()
    const two: WorkerContentBlock[] = [{ type: 'text', text: 'x' }, { type: 'mentions', v: 1, items: [whey] }, { type: 'mentions', v: 1, items: [whey] }]
    expect(checkDirectClientFrame(userMsg(two))).not.toBeNull()
  })

  it('refuses a tool_use or thinking block in a user message', () => {
    expect(checkDirectClientFrame(userMsg([{ type: 'text', text: 'x' }, { type: 'tool_use', id: 'u1', name: 'search_products', input: {} }]))).not.toBeNull()
    expect(checkDirectClientFrame(userMsg([{ type: 'thinking', thinking: 'x' }]))).not.toBeNull()
  })

  it('accepts a small answer frame and refuses a frame over 64 KiB', () => {
    const answer = (text: string): WorkerTurnFrame => ({
      type: 'tool_result',
      turn_id: 't2',
      tool_use_id: 'q1',
      content: [{ type: 'tool_result', tool_use_id: 'q1', content: [{ type: 'json', json: { answers: [text] } }] }],
    })
    expect(checkDirectClientFrame(answer('Yes'))).toBeNull()
    expect(checkDirectClientFrame(answer('é'.repeat(33_000)))).not.toBeNull()
  })
})
```

- [ ] **Step 2: Run the test and make sure it fails**

Run: `npx vitest run src/lib/chat/stream/direct-frames.test.ts`
Expected: FAIL, because `./direct-frames` does not exist.

- [ ] **Step 3: Write the implementation**

```typescript
import { MAX_MENTIONS, MESSAGE_TOO_LONG, TOO_MANY_MENTIONS } from '../../mentions/rules'
import type { WorkerTurnFrame } from './worker-frames'

/** Direct socket protocol, spec 1 sections 6, 8 and 10. */
export const DIRECT_PROTOCOL = 1

export interface SessionReadyFrame {
  type: 'session_ready'
  protocol: 1
  connection_id: string
  /** Unix seconds. The server closes the socket with 4401 at this time. */
  expires_at: number
}

export interface ResumeBeginFrame {
  type: 'resume_begin'
  /** Replay starts after this seq. The app rebuilds its provisional content above it. */
  after_seq: number
}

export type DirectTurnStatus = 'not_found' | 'pending' | 'running' | 'waiting_input' | 'completed' | 'failed'

export interface ResumeCompleteFrame {
  type: 'resume_complete'
  replayed_through: number
  resume_seq: number
  turn: { turn_id: string; status: DirectTurnStatus } | null
}

export interface DirectResumeFrame {
  type: 'resume'
  last_seq: number
  turn_id?: string
}

export type DirectCloseAction =
  | { kind: 'auth' }
  | { kind: 'unavailable' }
  | { kind: 'throttled'; retryAfterMs: number | null }
  | { kind: 'invalid' }
  | { kind: 'transient' }

const TURN_STATUSES: ReadonlySet<string> = new Set(['not_found', 'pending', 'running', 'waiting_input', 'completed', 'failed'])

const MAX_FRAME_BYTES = 64 * 1024
const MAX_TEXT_UNITS = 8000
const MAX_TEXT_BLOCKS = 16
const MAX_MENTION_ID = 256
const MAX_MENTION_LABEL = 300

const NOT_ACCEPTED = 'This message has content that chat does not accept.'
const EMPTY_MESSAGE = 'Type a message first.'
const TOO_LARGE = 'This message is too large to send.'
const TOO_MANY_PARTS = 'This message has too many parts.'
const BAD_MENTION = 'A mention in this message is not valid.'

function isSeq(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isTurnStatus(value: unknown): value is DirectTurnStatus {
  return typeof value === 'string' && TURN_STATUSES.has(value)
}

export function parseSessionReady(raw: Record<string, unknown>): SessionReadyFrame | null {
  if (raw.type !== 'session_ready' || raw.protocol !== DIRECT_PROTOCOL) return null
  if (typeof raw.connection_id !== 'string' || raw.connection_id.length === 0) return null
  if (!isSeq(raw.expires_at) || raw.expires_at === 0) return null
  return { type: 'session_ready', protocol: DIRECT_PROTOCOL, connection_id: raw.connection_id, expires_at: raw.expires_at }
}

export function parseResumeBegin(raw: Record<string, unknown>): ResumeBeginFrame | null {
  if (raw.type !== 'resume_begin' || !isSeq(raw.after_seq)) return null
  return { type: 'resume_begin', after_seq: raw.after_seq }
}

export function parseResumeComplete(raw: Record<string, unknown>): ResumeCompleteFrame | null {
  if (raw.type !== 'resume_complete' || !isSeq(raw.replayed_through) || !isSeq(raw.resume_seq)) return null
  let turn: ResumeCompleteFrame['turn'] = null
  if (raw.turn !== null) {
    if (!isRecord(raw.turn) || typeof raw.turn.turn_id !== 'string' || !isTurnStatus(raw.turn.status)) return null
    turn = { turn_id: raw.turn.turn_id, status: raw.turn.status }
  }
  return { type: 'resume_complete', replayed_through: raw.replayed_through, resume_seq: raw.resume_seq, turn }
}

/** A direct terminal turn_end carries the stable cursor. Null when it has none. */
export function terminalResumeSeq(raw: Record<string, unknown>): number | null {
  return isSeq(raw.resume_seq) ? raw.resume_seq : null
}

export function buildDirectChatWsUrl(origin: string, chatId: string): string {
  const url = new URL('/v1/chat/ws', origin)
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:'
  url.searchParams.set('chat_id', chatId)
  return url.toString()
}

export function buildDirectResumeFrame(lastSeq: number, turnId: string | null): DirectResumeFrame {
  return turnId ? { type: 'resume', last_seq: lastSeq, turn_id: turnId } : { type: 'resume', last_seq: lastSeq }
}

/** Spec 1 section 9, failure handling table. */
export function classifyDirectClose(code: number | undefined, reason: string | undefined): DirectCloseAction {
  switch (code) {
    case 4401:
      return { kind: 'auth' }
    case 4403:
      return { kind: 'unavailable' }
    case 4429: {
      const text = reason?.trim() ?? ''
      return { kind: 'throttled', retryAfterMs: /^\d+$/.test(text) ? Number(text) * 1000 : null }
    }
    case 1008:
    case 1009:
      return { kind: 'invalid' }
    default:
      return { kind: 'transient' }
  }
}

function utf8Bytes(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

/** Spec 1 section 10. The server closes the socket with 1008 for a frame that fails these checks. */
export function checkDirectClientFrame(frame: WorkerTurnFrame): string | null {
  if (utf8Bytes(JSON.stringify(frame)) > MAX_FRAME_BYTES) return TOO_LARGE
  if (frame.type !== 'user_msg') return null

  let textBlocks = 0
  let units = 0
  let hasWords = false
  let mentionBlocks = 0
  for (const block of frame.content) {
    if (block.type === 'text') {
      textBlocks++
      units += block.text.length
      if (block.text.trim().length > 0) hasWords = true
      continue
    }
    if (block.type === 'mentions') {
      mentionBlocks++
      if (mentionBlocks > 1 || block.v !== 1) return NOT_ACCEPTED
      if (block.items.length > MAX_MENTIONS) return TOO_MANY_MENTIONS
      for (const item of block.items) {
        if (item.type !== 'product' && item.type !== 'category') return BAD_MENTION
        if (item.id.length === 0 || item.id.length > MAX_MENTION_ID) return BAD_MENTION
        if (item.label.length === 0 || item.label.length > MAX_MENTION_LABEL) return BAD_MENTION
      }
      continue
    }
    return NOT_ACCEPTED
  }
  if (textBlocks > MAX_TEXT_BLOCKS) return TOO_MANY_PARTS
  if (!hasWords) return EMPTY_MESSAGE
  if (units > MAX_TEXT_UNITS) return MESSAGE_TOO_LONG
  return null
}
```

- [ ] **Step 4: Run the test and make sure it passes**

Run: `npx vitest run src/lib/chat/stream/direct-frames.test.ts`
Expected: PASS (24 tests, with the table rows).

- [ ] **Step 5: Typecheck, test, commit**

Run: `npm run typecheck && npm test`

```bash
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app add src/lib/chat/stream/direct-frames.ts src/lib/chat/stream/direct-frames.test.ts
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app commit -m "Add parsers and checks for the direct socket protocol (spec 1 sections 6, 8, 10)."
```

---

### Task 6: Row seqs in live state, the rebuild step, and no duplicate rows

**Files:**
- Modify: `src/lib/chat/stream/events.ts`
- Modify: `src/lib/chat/stream/worker-frames.ts` (`workerFrameToEvent` keeps the frame seq on card and activity events)
- Modify: `src/lib/chat/reduce-entry.ts`
- Test: `src/lib/chat/reduce-entry.test.ts` (create)

**Interfaces:**
- Consumes: `ChatMessage.seq` (Task 4).
- Produces:
  - `RenderEvent.seq?: number`, `RenderStartEvent.seq?: number`, `AgentActivityEvent.seq?: number`
  - `interface RebuildEvent { type: 'rebuild'; after_seq: number }`, added to `ChatStreamEvent`
  - `reduceEntry` rules:
    - A new live message gets `seq` from its event.
    - `rebuild` removes the non-user messages of this turn with `seq > after_seq`. It keeps the card whose `tool_use_id` is `pendingToolUseId`.
    - A content event (`text`, `reasoning`, `render`, `render_start`, `agent_activity`) whose `seq` is the seq of a message of another turn (or of a history message) changes nothing.

- [ ] **Step 1: Write the failing test**

Create `src/lib/chat/reduce-entry.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import type { ChatEntry, ChatMessage } from '../chat-types'
import { makeEmptyEntry, reduceEntry } from './reduce-entry'

const T = 'turn-now'

function withMessages(messages: ChatMessage[], pendingToolUseId: string | null = null): ChatEntry {
  return { ...makeEmptyEntry(), messages, pendingToolUseId }
}

const history: ChatMessage = { id: 'h1', role: 'assistant', content: 'old answer', status: 'sent', seq: 3 }
const localUser: ChatMessage = { id: 'u1', role: 'user', content: 'new question', status: 'sending', turn_id: T }

describe('row seqs in live state', () => {
  it('tags a live bubble and a live card with the row seq', () => {
    let entry = reduceEntry(makeEmptyEntry(), { type: 'text', text: 'Hel', append: true, seq: 5 }, T)
    entry = reduceEntry(entry, { type: 'render', tool_use_id: 'c1', component: 'render_products', input: {}, seq: 5 }, T)
    expect(entry.messages.map(message => message.seq)).toEqual([5, 5])
  })
})

describe('rebuild', () => {
  it('removes provisional content of the turn above after_seq, then takes the replayed block', () => {
    let entry = withMessages([history, localUser])
    entry = reduceEntry(entry, { type: 'text', text: 'Magnes', append: true, seq: 5 }, T)
    entry = reduceEntry(entry, { type: 'render_start', tool_use_id: 'c1', component: 'render_products', seq: 5 }, T)
    entry = reduceEntry(entry, { type: 'rebuild', after_seq: 4 }, T)
    expect(entry.messages.map(message => message.id)).toEqual(['h1', 'u1'])

    entry = reduceEntry(entry, { type: 'text', text: 'Magnesium glycinate.', seq: 5 }, T)
    const answers = entry.messages.filter(message => message.role === 'assistant' && message.turn_id === T)
    expect(answers.map(message => message.content)).toEqual(['Magnesium glycinate.'])
  })

  it('keeps content at or below after_seq, user messages, and other turns', () => {
    let entry = withMessages([history, localUser])
    entry = reduceEntry(entry, { type: 'text', text: 'settled', seq: 4 }, T)
    entry = reduceEntry(entry, { type: 'rebuild', after_seq: 4 }, T)
    expect(entry.messages.map(message => message.content)).toEqual(['old answer', 'new question', 'settled'])
  })

  it('keeps the pending human-input card, so its draft answer stays', () => {
    let entry = withMessages([localUser])
    const questions = { title: 'Pick one', questions: [{ question_text: 'Goal?', options: ['Sleep', 'Focus'] }] }
    entry = reduceEntry(entry, { type: 'render', tool_use_id: 'q1', component: 'show_multiple_choice_questions', input: questions, seq: 6 }, T)
    const cardId = entry.messages.find(message => message.role === 'tool_use')?.id
    entry = reduceEntry(entry, { type: 'rebuild', after_seq: 4 }, T)
    expect(entry.pendingToolUseId).toBe('q1')
    expect(entry.messages.find(message => message.role === 'tool_use')?.id).toBe(cardId)

    entry = reduceEntry(entry, { type: 'render', tool_use_id: 'q1', component: 'show_multiple_choice_questions', input: questions, seq: 6 }, T)
    expect(entry.messages.filter(message => message.role === 'tool_use').map(message => message.id)).toEqual([cardId])
  })
})

describe('no duplicate rows', () => {
  it('ignores content whose seq another turn or the history already shows', () => {
    const entry = withMessages([history, localUser])
    expect(reduceEntry(entry, { type: 'text', text: 'old answer', seq: 3 }, T)).toBe(entry)
    expect(reduceEntry(entry, { type: 'agent_activity', tool_use_id: 'a1', name: 'lookup', label: 'Looking up', status: 'complete', seq: 3 }, T)).toBe(entry)
    expect(reduceEntry(entry, { type: 'render', tool_use_id: 'c9', component: 'render_products', input: {}, seq: 3 }, T)).toBe(entry)
  })

  it('still applies content of the same turn with the same seq', () => {
    let entry = reduceEntry(withMessages([localUser]), { type: 'text', text: 'Hel', append: true, seq: 5 }, T)
    entry = reduceEntry(entry, { type: 'text', text: 'Hello', seq: 5 }, T)
    expect(entry.messages.filter(message => message.role === 'assistant').map(message => message.content)).toEqual(['Hello'])
  })
})
```

- [ ] **Step 2: Run the test and make sure it fails**

Run: `npx vitest run src/lib/chat/reduce-entry.test.ts`
Expected: FAIL. The typecheck in vitest does not stop the run, but the `rebuild` case does not exist and the messages have no seq.

- [ ] **Step 3: Add the event fields**

In `src/lib/chat/stream/events.ts`:

1. Add `| RebuildEvent` to the `ChatStreamEvent` union, after `ChatMetaEvent`.
2. Add `seq?: number` with the comment `/** Row seq from the frame. */` to `AgentActivityEvent`, `RenderEvent` and `RenderStartEvent`.
3. Add:

```typescript
/**
 * Direct route only (spec 1 section 8). Replay starts after `after_seq`.
 * The app removes its provisional content of the turn above that seq before the replay arrives.
 */
export interface RebuildEvent {
  type: 'rebuild'
  after_seq: number
}
```

4. Change the file comment "Events streamed from the Fastify proxy over one chat turn." to "Events streamed over one chat turn, from the Fastify proxy or from the Worker direct route."

- [ ] **Step 4: Keep the frame seq in `workerFrameToEvent`**

In `src/lib/chat/stream/worker-frames.ts`, add a helper under `isRecord`:

```typescript
function seqOf(frame: Record<string, unknown>): { seq?: number } {
  return typeof frame.seq === 'number' ? { seq: frame.seq } : {}
}
```

Then add `...seqOf(f)` to the returned object of these branches: the `block_end` render branch, the `tool_use_start` branch, the `tool_use` branch, and both `agent_activity` branches. Example for `tool_use_start`:

```typescript
  if (f.type === 'tool_use_start' && typeof f.tool_use_id === 'string' && typeof f.name === 'string') {
    return { type: 'render_start', tool_use_id: f.tool_use_id, component: f.name, ...seqOf(f) }
  }
```

Do not add the seq to `text` and `reasoning` events here. Both sessions add it, as today.

- [ ] **Step 5: Change the reducer**

In `src/lib/chat/reduce-entry.ts`:

1. In `bubble()`, replace the `sourceSeqs` spread with:

```typescript
    ...(seq !== undefined ? { sourceSeqs: [seq], seq } : {}),
```

2. Add these helpers above `reduceEntry`:

```typescript
type ContentEvent = Extract<ChatStreamEvent, { type: 'text' | 'reasoning' | 'render' | 'render_start' | 'agent_activity' }>

function isContentEvent(event: ChatStreamEvent): event is ContentEvent {
  return event.type === 'text' || event.type === 'reasoning' || event.type === 'render'
    || event.type === 'render_start' || event.type === 'agent_activity'
}

/** A replay can resend a row that the history or an earlier turn already shows. Show it once. */
function shownByAnotherTurn(entry: ChatEntry, turnId: string, seq: number | undefined): boolean {
  if (seq === undefined) return false
  return entry.messages.some(message => message.seq === seq && message.turn_id !== turnId)
}

function isPendingCard(message: ChatMessage, pendingToolUseId: string | null): boolean {
  if (!pendingToolUseId || message.role !== 'tool_use' || typeof message.content === 'string') return false
  return 'tool_use_id' in message.content && message.content.tool_use_id === pendingToolUseId
}

/** Spec 1 section 8: remove the provisional content of this turn above the replay start. */
function rebuildTurn(entry: ChatEntry, turnId: string, afterSeq: number): ChatEntry {
  return {
    ...entry,
    messages: entry.messages.filter(message => {
      if (message.turn_id !== turnId || message.role === 'user') return true
      if (message.seq === undefined || message.seq <= afterSeq) return true
      return isPendingCard(message, entry.pendingToolUseId)
    }),
  }
}
```

3. At the start of `reduceEntry`, before `stampTurnStart`, add:

```typescript
  if (isContentEvent(event) && shownByAnotherTurn(entry, turnId, event.seq)) return entry
```

4. In the `render_start` case, add `...(event.seq !== undefined && { seq: event.seq }),` to the new message.

5. In the `render` case, add `...(event.seq !== undefined && { seq: event.seq }),` to the new message. Change the in-place update to:

```typescript
        : next.messages.map((message, i) => i === idx
          ? { ...message, content, ...(message.seq === undefined && event.seq !== undefined && { seq: event.seq }) }
          : message)
```

6. Add a case before `case 'done'`:

```typescript
    case 'rebuild':
      return rebuildTurn(next, turnId, event.after_seq)
```

- [ ] **Step 6: Run the tests and make sure they pass**

Run: `npx vitest run src/lib/chat/reduce-entry.test.ts src/protocol.test.ts src/opus-code-review-attack.test.ts`
Expected: PASS. The legacy protocol tests still pass.

- [ ] **Step 7: Typecheck, test, commit**

Run: `npm run typecheck && npm test`

```bash
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app add src/lib/chat/stream/events.ts src/lib/chat/stream/worker-frames.ts src/lib/chat/reduce-entry.ts src/lib/chat/reduce-entry.test.ts
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app commit -m "Keep row seqs in live chat state and rebuild provisional content on resume (spec 1 section 8)."
```

---

### Task 7: DirectChatSession

**Files:**
- Modify: `src/lib/chat/stream/ChatTransportSession.ts` (optional `turnId`)
- Create: `src/lib/chat/stream/DirectChatSession.ts`
- Create: `src/lib/chat/stream/direct-test-kit.ts` (fakes for the three test files; no test runs in it)
- Test: `src/lib/chat/stream/DirectChatSession.handshake.test.ts`
- Test: `src/lib/chat/stream/DirectChatSession.recovery.test.ts`
- Test: `src/lib/chat/stream/DirectChatSession.lifecycle.test.ts`

**Interfaces:**
- Consumes: `ChatAuth`, `ChatTokenResult` (Task 2). `AccessCheck` (Task 3). Everything in `direct-frames.ts` (Task 5). `RebuildEvent` (Task 6). `buildWorkerTurnFrame`, `workerFrameToEvent`, `isOutboundTextEcho`, `WorkerTurnFrame` from `worker-frames.ts`. `ChatSocketOptions` from `ChatSession.ts`.
- Produces:
  - `ChatTransportSendRequest.turnId?: string`: the wire turn id. A retry passes the same id again.
  - `type ChatTurnErrorKind = 'retryable' | 'auth' | 'unavailable' | 'invalid' | 'closed' | 'config'`
  - `class ChatTurnError extends Error { kind: ChatTurnErrorKind }`
  - `interface AppLifecycle { isForeground(): boolean; subscribe(listener: (foreground: boolean) => void): () => void }`
  - `interface DirectChatSessionDeps { origin; chatId; userId; auth: ChatAuth; createWebSocket(url, protocols?, options?): WebSocket; makeTurnId(): string; checkAccess(chatId, token): Promise<AccessCheck>; fetchResumeSeq(chatId): Promise<number>; lifecycle?: AppLifecycle; onAuthFailed?(); onChatIdChange?(oldId, newId); random?(): number; now?(): number; log?(event, fields) }`
  - `class DirectChatSession implements ChatTransportSession` with `preconnect(lastSeq?: number): void` and the `ChatTransportSession` members.
  - Constants: `SETUP_DEADLINE_MS = 15_000`, `RETRY_DELAYS_MS = [1000, 2000, 5000]`, `TURN_TIMEOUT_MS = 180_000`, `RENEW_BEFORE_EXPIRY_MS = 60_000`, `RENEW_JITTER_MS = 10_000`, `MIN_RENEW_DELAY_MS = 10_000`.

**Behavior summary (spec 1 sections 6, 8 and 9):**

| Event | What the session does |
|---|---|
| Socket open | Waits for `session_ready`. Sends nothing before it. |
| `session_ready` | Stores `expires_at`, plans the renewal, sends `resume {last_seq, turn_id?}`. |
| `resume_begin` | Gives the open turn a `rebuild` event. |
| Replay content | Gives it to the open turn. Drops the user row. Does not reset the 180 second timer. |
| `resume_complete` | Sets the cursor to `resume_seq`. Then by turn status: `not_found` sends the turn, `pending`/`running` waits, `completed`/`waiting_input` ends the turn with `done`, `failed` ends it with one generic error. A missing turn counts as `not_found`. |
| Terminal `turn_end` | Sets the cursor to its `resume_seq`, ends the turn with `done`. |
| `4401` | One forced refresh per recovery cycle, then a new socket. A second `4401` shows sign-in. |
| `4403`, `unknown_chat`, `not_owner` | Ends the turn as `unavailable`. No retry. |
| `4429` | Waits the close reason seconds, else the next retry step. |
| `1008`, `1009` | Ends the turn as `invalid`. No resend. |
| Other close | Retries at 1, 2 and 5 seconds with jitter, then ends the turn as `retryable`. The first close before `onopen` in a cycle calls the access check once. |
| No `resume_complete` in 15 seconds | Closes the socket and handles it as a close. |
| `invalid_cursor` | Reloads the cursor from the history get once, then opens a new socket. |
| 60 seconds before expiry | Replaces the socket and resumes the same turn. In the background it waits for the foreground. |
| Background | Stops the reconnect and renewal timers. Foreground starts the due work. |
| Idle close | No reconnect. The next send or preconnect opens a socket. |

- [ ] **Step 1: Add the turn id to the send request**

In `src/lib/chat/stream/ChatTransportSession.ts`, inside `interface ChatTransportSendRequest`, add:

```typescript
  /** Wire turn id. The direct session uses it, and a retry sends the same id again. The legacy session makes its own. */
  turnId?: string
```

Change the interface comment "Implementations: - ChatSession: WebSocket-backed (worker_ws transport)" to list both: `ChatSession` (Railway proxy) and `DirectChatSession` (Worker direct route, spec 1).

- [ ] **Step 2: Write the test kit**

Create `src/lib/chat/stream/direct-test-kit.ts`:

```typescript
import { vi } from 'vitest'
import type { ChatAuth, ChatTokenResult } from '../auth-coordinator'
import type { AccessCheck } from '../direct-http'
import type { ChatStreamEvent } from './events'
import { DirectChatSession, type AppLifecycle, type DirectChatSessionDeps } from './DirectChatSession'

/** Fakes for the DirectChatSession tests. No test runs in this file. */

export const CHAT_ID = '11111111-1111-4111-8111-111111111111'
export const ORIGIN = 'https://chat.example.com'
export const NOW_S = 1_800_000_000

export class FakeSocket {
  static all: FakeSocket[] = []
  readonly sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null
  readyState = 0
  closedWith: { code?: number; reason?: string } | null = null

  constructor(
    readonly url: string,
    readonly protocols: string | string[] | undefined,
    readonly headers: Record<string, string>,
  ) {
    FakeSocket.all.push(this)
  }

  send(data: string) { this.sent.push(data) }

  /** A close that the app asks for. */
  close(code?: number, reason?: string) {
    if (this.readyState === 3) return
    this.readyState = 3
    this.closedWith = { code, reason }
    this.onclose?.({ code: code ?? 1000, reason: reason ?? '' })
  }

  /** A close that the server or the network causes. */
  serverClose(code: number, reason = '') {
    this.readyState = 3
    this.onclose?.({ code, reason })
  }

  open() {
    this.readyState = 1
    this.onopen?.()
  }

  emit(frame: unknown) { this.onmessage?.({ data: JSON.stringify(frame) }) }

  frames(): Array<Record<string, unknown>> {
    return this.sent.map(raw => JSON.parse(raw) as Record<string, unknown>)
  }

  /** Open the socket and send session_ready. */
  ready(expiresAt = NOW_S + 3600, connectionId = 'conn-1') {
    this.open()
    this.emit({ type: 'session_ready', protocol: 1, connection_id: connectionId, expires_at: expiresAt })
  }
}

export function fakeAuth(tokens: string[] = ['jwt-1', 'jwt-2', 'jwt-3']) {
  let index = 0
  const current = (): ChatTokenResult => ({
    kind: 'token',
    token: tokens[Math.min(index, tokens.length - 1)] ?? 'jwt',
    expiresAt: NOW_S + 3600,
  })
  const token = vi.fn(async (): Promise<ChatTokenResult> => current())
  const forceRefresh = vi.fn(async (): Promise<ChatTokenResult> => {
    index++
    return current()
  })
  const auth: ChatAuth = { token, forceRefresh }
  return { auth, token, forceRefresh }
}

export function fakeLifecycle() {
  let foreground = true
  const listeners = new Set<(foreground: boolean) => void>()
  const lifecycle: AppLifecycle = {
    isForeground: () => foreground,
    subscribe: listener => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  const set = (value: boolean) => {
    foreground = value
    for (const listener of listeners) listener(value)
  }
  return { lifecycle, set }
}

export function makeSession(overrides: Partial<DirectChatSessionDeps> = {}) {
  FakeSocket.all = []
  const auth = fakeAuth()
  const checkAccess = vi.fn(async (): Promise<AccessCheck> => ({ kind: 'ok' }))
  const fetchResumeSeq = vi.fn(async () => 0)
  const onAuthFailed = vi.fn()
  const onChatIdChange = vi.fn()
  const session = new DirectChatSession({
    origin: ORIGIN,
    chatId: CHAT_ID,
    userId: 'user-1',
    auth: auth.auth,
    createWebSocket: (url, protocols, options) => new FakeSocket(url, protocols, options?.headers ?? {}) as unknown as WebSocket,
    makeTurnId: () => 'turn-1',
    checkAccess,
    fetchResumeSeq,
    onAuthFailed,
    onChatIdChange,
    random: () => 0,
    ...overrides,
  })
  return { session, auth, checkAccess, fetchResumeSeq, onAuthFailed, onChatIdChange }
}

export function latest(): FakeSocket {
  const socket = FakeSocket.all.at(-1)
  if (!socket) throw new Error('no socket')
  return socket
}

/** Run pending promise work and zero-delay timers under fake timers. */
export function settle(): Promise<void> {
  return vi.advanceTimersByTimeAsync(0)
}

export function startTurn(session: DirectChatSession, text = 'hi', lastSeq = 0, turnId?: string) {
  const events: ChatStreamEvent[] = []
  const done = session.send(
    { messages: [{ role: 'user', content: text }], lastSeq, ...(turnId !== undefined && { turnId }) },
    event => { events.push(event) },
  )
  const outcome: Promise<'resolved' | unknown> = done.then(() => 'resolved' as const, (error: unknown) => error)
  return { events, outcome }
}

export function complete(
  socket: FakeSocket,
  resumeSeq: number,
  turn: { turn_id: string; status: string } | null,
  replayedThrough = resumeSeq,
) {
  socket.emit({ type: 'resume_complete', replayed_through: replayedThrough, resume_seq: resumeSeq, turn })
}
```

- [ ] **Step 3: Write the handshake tests**

Create `src/lib/chat/stream/DirectChatSession.handshake.test.ts`:

```typescript
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatTurnError } from './DirectChatSession'
import { CHAT_ID, FakeSocket, NOW_S, complete, latest, makeSession, settle, startTurn } from './direct-test-kit'

beforeEach(() => { vi.useFakeTimers({ now: NOW_S * 1000 }) })
afterEach(() => { vi.useRealTimers() })

describe('direct handshake (spec 1 section 6)', () => {
  it('opens the socket with a bearer header, no subprotocol, and only chat_id in the URL', async () => {
    const { session } = makeSession()
    startTurn(session)
    await settle()
    const socket = latest()
    expect(socket.url).toBe(`wss://chat.example.com/v1/chat/ws?chat_id=${CHAT_ID}`)
    expect(socket.protocols).toBeUndefined()
    expect(socket.headers).toEqual({ Authorization: 'Bearer jwt-1' })
  })

  it('sends nothing before session_ready, then resumes with the cursor and the turn id', async () => {
    const { session } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.open()
    expect(socket.frames()).toEqual([])
    socket.emit({ type: 'session_ready', protocol: 1, connection_id: 'c1', expires_at: NOW_S + 3600 })
    expect(socket.frames()).toEqual([{ type: 'resume', last_seq: 7, turn_id: 'turn-1' }])
  })

  it('refuses a frame over the limits before a socket opens', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'a'.repeat(8001))
    const error = await outcome
    expect(error).toBeInstanceOf(ChatTurnError)
    expect((error as ChatTurnError).kind).toBe('invalid')
    await settle()
    expect(FakeSocket.all).toHaveLength(0)
  })
})

describe('turn status at resume_complete (spec 1 section 8)', () => {
  it('sends the turn for not_found and ends it at the terminal turn_end with its resume_seq', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    socket.emit({ type: 'resume_begin', after_seq: 7 })
    complete(socket, 7, { turn_id: 'turn-1', status: 'not_found' })
    expect(socket.frames()[1]).toEqual({ type: 'user_msg', turn_id: 'turn-1', content: [{ type: 'text', text: 'hi' }] })

    socket.emit({ type: 'block_end', seq: 8, block: { type: 'text', text: 'hi' } })
    socket.emit({ type: 'turn_begin', turn_id: 'turn-1', seq: 8 })
    socket.emit({ type: 'delta', seq: 9, block: { type: 'text', text: 'Hel' } })
    socket.emit({ type: 'block_end', seq: 9, block: { type: 'text', text: 'Hello' } })
    expect(session.confirmedSeq).toBe(7)
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 9, resume_seq: 9 })

    expect(await outcome).toBe('resolved')
    expect(session.confirmedSeq).toBe(9)
    expect(events).toEqual([
      { type: 'rebuild', after_seq: 7 },
      { type: 'text', text: 'Hel', append: true, seq: 9 },
      { type: 'text', text: 'Hello', seq: 9 },
      { type: 'done', version: 9 },
    ])
  })

  it('treats a missing turn as not_found', async () => {
    const { session } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, null)
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume', 'user_msg'])
  })

  it('observes a running turn and does not send it again', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, { turn_id: 'turn-1', status: 'running' })
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 9, resume_seq: 9 })
    expect(await outcome).toBe('resolved')
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume'])
  })

  it('ends a completed turn after the replay, with no live turn_end, and drops the replayed user row', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    socket.emit({ type: 'resume_begin', after_seq: 7 })
    socket.emit({ type: 'block_end', seq: 8, block: { type: 'text', text: 'hi' } })
    socket.emit({ type: 'block_end', seq: 9, block: { type: 'text', text: 'Fish oil.' } })
    complete(socket, 9, { turn_id: 'turn-1', status: 'completed' })
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([
      { type: 'rebuild', after_seq: 7 },
      { type: 'text', text: 'Fish oil.', seq: 9 },
      { type: 'done', version: 9 },
    ])
    expect(socket.frames().some(frame => frame.type === 'user_msg')).toBe(false)
  })

  it('shows one generic failure for a failed turn and sends nothing more', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 8, { turn_id: 'turn-1', status: 'failed' })
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([{ type: 'error', message: expect.any(String), recoverable: false }])
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume'])
  })

  it('ends the local turn at waiting_input and keeps the replayed question card', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    socket.emit({ type: 'resume_begin', after_seq: 7 })
    const question = { type: 'tool_use', id: 'q1', name: 'show_multiple_choice_questions', input: { title: 'Pick', questions: [] } }
    socket.emit({ type: 'tool_use', seq: 9, block: question })
    complete(socket, 8, { turn_id: 'turn-1', status: 'waiting_input' }, 9)
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([
      { type: 'rebuild', after_seq: 7 },
      { type: 'render', tool_use_id: 'q1', component: 'show_multiple_choice_questions', input: { title: 'Pick', questions: [] }, seq: 9 },
      { type: 'done', version: 8 },
    ])
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume'])
  })

  it('ends the turn with an error bubble on a business error frame', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, { turn_id: 'turn-1', status: 'not_found' })
    socket.emit({ type: 'error', code: 'tool_pending', message: 'Answer the question first.', turn_id: 'turn-1' })
    expect(await outcome).toBe('resolved')
    expect(events).toEqual([{ type: 'error', message: 'Answer the question first.', recoverable: false }])
  })
})

describe('preconnect', () => {
  it('resumes without a turn id, and a later send goes out at once on the ready socket', async () => {
    const { session } = makeSession()
    session.preconnect(40)
    await settle()
    const socket = latest()
    socket.ready()
    expect(socket.frames()).toEqual([{ type: 'resume', last_seq: 40 }])
    complete(socket, 40, null)
    startTurn(session, 'next', 40)
    expect(socket.frames()[1]).toEqual({ type: 'user_msg', turn_id: 'turn-1', content: [{ type: 'text', text: 'next' }] })
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('sends a turn that comes during setup at resume_complete', async () => {
    const { session } = makeSession()
    session.preconnect(40)
    await settle()
    const socket = latest()
    socket.ready()
    startTurn(session, 'next', 40)
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume'])
    complete(socket, 40, null)
    expect(socket.frames().map(frame => frame.type)).toEqual(['resume', 'user_msg'])
  })

  it('never moves the cursor from content frames', async () => {
    const { session } = makeSession()
    session.preconnect(40)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 40, null)
    socket.emit({ type: 'block_end', seq: 41, block: { type: 'text', text: 'x' } })
    socket.emit({ type: 'tool_use', seq: 42, block: { type: 'tool_use', id: 't', name: 'render_products', input: {} } })
    socket.emit({ type: 'chat_meta', chat_id: CHAT_ID, version: 99 })
    expect(session.confirmedSeq).toBe(40)
  })
})

describe('fork', () => {
  it('adopts the chat id from chat_meta and passes the event to the turn', async () => {
    const { session, onChatIdChange } = makeSession()
    const { events } = startTurn(session, 'hi', 0)
    await settle()
    const socket = latest()
    socket.ready()
    socket.emit({ type: 'chat_meta', chat_id: 'fork-1', version: 3, title: 'Sleep' })
    expect(onChatIdChange).toHaveBeenCalledWith(CHAT_ID, 'fork-1')
    expect(session.chatId).toBe('fork-1')
    expect(events).toContainEqual({ type: 'chat_meta', chat_id: 'fork-1', version: 3, title: 'Sleep' })
  })
})
```

- [ ] **Step 4: Write the recovery tests**

Create `src/lib/chat/stream/DirectChatSession.recovery.test.ts`:

```typescript
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatTurnError } from './DirectChatSession'
import { CHAT_ID, FakeSocket, NOW_S, complete, latest, makeSession, settle, startTurn } from './direct-test-kit'

beforeEach(() => { vi.useFakeTimers({ now: NOW_S * 1000 }) })
afterEach(() => { vi.useRealTimers() })

function kindOf(value: unknown): string | null {
  return value instanceof ChatTurnError ? value.kind : null
}

describe('auth recovery (spec 1 section 9)', () => {
  it('refreshes once after 4401 and resumes the same turn with the new token', async () => {
    const { session, auth } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    const first = latest()
    first.ready()
    complete(first, 7, { turn_id: 'turn-1', status: 'not_found' })
    first.serverClose(4401, 'auth_expired')
    await settle()
    expect(auth.forceRefresh).toHaveBeenCalledOnce()
    const second = latest()
    expect(second).not.toBe(first)
    expect(second.headers.Authorization).toBe('Bearer jwt-2')
    second.ready()
    expect(second.frames()).toEqual([{ type: 'resume', last_seq: 7, turn_id: 'turn-1' }])
  })

  it('shows sign-in after a second 4401 in one recovery cycle', async () => {
    const { session, onAuthFailed } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(4401)
    await settle()
    latest().serverClose(4401)
    await settle()
    expect(kindOf(await outcome)).toBe('auth')
    expect(onAuthFailed).toHaveBeenCalledOnce()
  })

  it('treats a refresh that fails on the network as a retry, not as a sign-out', async () => {
    const { session, auth, onAuthFailed } = makeSession()
    auth.forceRefresh.mockResolvedValueOnce({ kind: 'unavailable' })
    startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(4401)
    await settle()
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1000)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    expect(onAuthFailed).not.toHaveBeenCalled()
  })
})

describe('close codes', () => {
  it('stops on 4403 and does not retry', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    latest().ready()
    latest().serverClose(4403)
    expect(kindOf(await outcome)).toBe('unavailable')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('waits the seconds in the 4429 close reason', async () => {
    const { session } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    latest().ready()
    latest().serverClose(4429, '12')
    await vi.advanceTimersByTimeAsync(11_999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('stops on 1008 and does not send the turn again', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, { turn_id: 'turn-1', status: 'not_found' })
    socket.serverClose(1008)
    expect(kindOf(await outcome)).toBe('invalid')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('retries a transient close at 1, 2 and 5 seconds, then offers a retry', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    latest().ready()
    latest().serverClose(1006)
    for (const delay of [1000, 2000, 5000]) {
      await vi.advanceTimersByTimeAsync(delay - 1)
      const count = FakeSocket.all.length
      await vi.advanceTimersByTimeAsync(1)
      await settle()
      expect(FakeSocket.all).toHaveLength(count + 1)
      latest().ready()
      latest().serverClose(1011)
    }
    expect(kindOf(await outcome)).toBe('retryable')
  })
})

describe('opaque upgrade failure', () => {
  it('calls the access check once per cycle with the same token, then retries', async () => {
    const { session, checkAccess } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(1006)
    await settle()
    expect(checkAccess).toHaveBeenCalledWith(CHAT_ID, 'jwt-1')
    await vi.advanceTimersByTimeAsync(1000)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    latest().serverClose(1006)
    await settle()
    expect(checkAccess).toHaveBeenCalledOnce()
  })

  it('ends the turn as unavailable when the access check finds no chat', async () => {
    const { session, checkAccess } = makeSession()
    checkAccess.mockResolvedValueOnce({ kind: 'unavailable' })
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(1006)
    expect(kindOf(await outcome)).toBe('unavailable')
  })

  it('refreshes once when the access check gives 401', async () => {
    const { session, checkAccess, auth } = makeSession()
    checkAccess.mockResolvedValueOnce({ kind: 'auth' })
    startTurn(session, 'hi', 7)
    await settle()
    latest().serverClose(1006)
    await settle()
    expect(auth.forceRefresh).toHaveBeenCalledOnce()
    expect(FakeSocket.all).toHaveLength(2)
  })
})

describe('setup deadline', () => {
  it('closes a socket with no resume_complete after 15 seconds and retries', async () => {
    const { session } = makeSession()
    startTurn(session, 'hi', 7)
    await settle()
    const first = latest()
    first.ready()
    await vi.advanceTimersByTimeAsync(14_999)
    expect(first.readyState).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(first.readyState).toBe(3)
    await vi.advanceTimersByTimeAsync(1000)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
  })
})

describe('invalid_cursor', () => {
  it('reloads the cursor once from the history get and resumes from it', async () => {
    const { session, fetchResumeSeq } = makeSession()
    fetchResumeSeq.mockResolvedValueOnce(5)
    startTurn(session, 'hi', 70)
    await settle()
    const first = latest()
    first.ready()
    first.emit({ type: 'error', code: 'invalid_cursor', message: 'bad cursor' })
    await settle()
    expect(fetchResumeSeq).toHaveBeenCalledOnce()
    const second = latest()
    expect(second).not.toBe(first)
    second.ready()
    expect(second.frames()).toEqual([{ type: 'resume', last_seq: 5, turn_id: 'turn-1' }])
  })
})
```

- [ ] **Step 5: Write the lifecycle tests**

Create `src/lib/chat/stream/DirectChatSession.lifecycle.test.ts`:

```typescript
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatTokenResult } from '../auth-coordinator'
import { ChatTurnError, TURN_TIMEOUT_MS } from './DirectChatSession'
import { FakeSocket, NOW_S, complete, fakeLifecycle, latest, makeSession, settle, startTurn } from './direct-test-kit'

beforeEach(() => { vi.useFakeTimers({ now: NOW_S * 1000 }) })
afterEach(() => { vi.useRealTimers() })

function kindOf(value: unknown): string | null {
  return value instanceof ChatTurnError ? value.kind : null
}

describe('renewal before expiry (spec 1 section 9)', () => {
  it('renews during a turn about 60 seconds before expiry and resumes the same turn id', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const first = latest()
    first.ready(NOW_S + 150)
    complete(first, 7, { turn_id: 'turn-1', status: 'not_found' })
    await vi.advanceTimersByTimeAsync(89_999)
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    const second = latest()
    expect(second).not.toBe(first)
    expect(first.closedWith).toEqual({ code: 1000, reason: 'renew' })
    second.ready(NOW_S + 3600)
    expect(second.frames()).toEqual([{ type: 'resume', last_seq: 7, turn_id: 'turn-1' }])
    complete(second, 7, { turn_id: 'turn-1', status: 'running' })
    second.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 9, resume_seq: 9 })
    expect(await outcome).toBe('resolved')
    expect(events.at(-1)).toEqual({ type: 'done', version: 9 })
  })

  it('renews an idle preconnected socket with no turn id', async () => {
    const { session } = makeSession()
    session.preconnect(40)
    await settle()
    const first = latest()
    first.ready(NOW_S + 3600)
    complete(first, 40, null)
    await vi.advanceTimersByTimeAsync(3_540_000)
    await settle()
    const second = latest()
    expect(second).not.toBe(first)
    second.ready(NOW_S + 7200)
    expect(second.frames()).toEqual([{ type: 'resume', last_seq: 40 }])
  })

  it('ignores frames and the close of a replaced socket', async () => {
    const { session } = makeSession()
    const { events, outcome } = startTurn(session, 'hi', 7)
    await settle()
    const first = latest()
    first.ready(NOW_S + 150)
    complete(first, 7, { turn_id: 'turn-1', status: 'not_found' })
    await vi.advanceTimersByTimeAsync(90_000)
    await settle()
    const second = latest()
    first.emit({ type: 'block_end', seq: 30, block: { type: 'text', text: 'stale' } })
    first.serverClose(1011)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(FakeSocket.all).toHaveLength(2)
    expect(events.some(event => event.type === 'text')).toBe(false)
    second.ready(NOW_S + 3600)
    complete(second, 7, { turn_id: 'turn-1', status: 'running' })
    second.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 9, resume_seq: 9 })
    expect(await outcome).toBe('resolved')
  })
})

describe('background and foreground', () => {
  it('holds a reconnect in the background and runs it on foreground', async () => {
    const life = fakeLifecycle()
    const { session } = makeSession({ lifecycle: life.lifecycle })
    startTurn(session, 'hi', 7)
    await settle()
    latest().ready()
    life.set(false)
    latest().serverClose(1006)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(FakeSocket.all).toHaveLength(1)
    life.set(true)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('renews on foreground when the expiry is near', async () => {
    const life = fakeLifecycle()
    const { session } = makeSession({ lifecycle: life.lifecycle })
    session.preconnect(40)
    await settle()
    const first = latest()
    first.ready(NOW_S + 3600)
    complete(first, 40, null)
    life.set(false)
    await vi.advanceTimersByTimeAsync(3_550_000)
    expect(FakeSocket.all).toHaveLength(1)
    life.set(true)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
    expect(first.closedWith).toEqual({ code: 1000, reason: 'renew' })
  })

  it('does not renew on foreground when the expiry is far, and renews later on time', async () => {
    const life = fakeLifecycle()
    const { session } = makeSession({ lifecycle: life.lifecycle })
    session.preconnect(40)
    await settle()
    latest().ready(NOW_S + 3600)
    complete(latest(), 40, null)
    life.set(false)
    await vi.advanceTimersByTimeAsync(60_000)
    life.set(true)
    await settle()
    expect(FakeSocket.all).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(3_480_000)
    await settle()
    expect(FakeSocket.all).toHaveLength(2)
  })
})

describe('generation guards and closing', () => {
  it('opens no socket when the session closes during the token request', async () => {
    let release: (value: ChatTokenResult) => void = () => {}
    const { session, auth } = makeSession()
    auth.token.mockImplementationOnce(() => new Promise<ChatTokenResult>(resolve => { release = resolve }))
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    session.close()
    release({ kind: 'token', token: 'late', expiresAt: NOW_S + 3600 })
    await settle()
    expect(FakeSocket.all).toHaveLength(0)
    expect(kindOf(await outcome)).toBe('closed')
  })

  it('close() ends the open turn and closes the socket', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    session.close()
    expect(socket.readyState).toBe(3)
    expect(kindOf(await outcome)).toBe('closed')
    expect(session.isClosed).toBe(true)
  })

  it('abort() ends the local turn and keeps the socket', async () => {
    const { session } = makeSession()
    const { outcome } = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, { turn_id: 'turn-1', status: 'not_found' })
    session.abort()
    expect(await outcome).toBeInstanceOf(Error)
    expect(socket.readyState).toBe(1)
    expect(session.inFlight).toBe(false)
  })

  it('does not reconnect an idle session after a close', async () => {
    const { session } = makeSession()
    session.preconnect(0)
    await settle()
    latest().ready()
    complete(latest(), 0, null)
    latest().serverClose(1006)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(FakeSocket.all).toHaveLength(1)
  })
})

describe('retry of a sent turn', () => {
  it('times out after 180 seconds as retryable, and a retry with the same id asks for its status', async () => {
    const { session } = makeSession()
    const first = startTurn(session, 'hi', 7)
    await settle()
    const socket = latest()
    socket.ready()
    complete(socket, 7, { turn_id: 'turn-1', status: 'not_found' })
    await vi.advanceTimersByTimeAsync(TURN_TIMEOUT_MS)
    expect(kindOf(await first.outcome)).toBe('retryable')

    const retry = startTurn(session, 'hi', 7, 'turn-1')
    await settle()
    const fresh = latest()
    expect(fresh).not.toBe(socket)
    fresh.ready()
    expect(fresh.frames()).toEqual([{ type: 'resume', last_seq: 7, turn_id: 'turn-1' }])
    complete(fresh, 9, { turn_id: 'turn-1', status: 'completed' })
    expect(await retry.outcome).toBe('resolved')
    expect(fresh.frames().some(frame => frame.type === 'user_msg')).toBe(false)
  })
})
```

- [ ] **Step 6: Run the tests and make sure they fail**

Run: `npx vitest run src/lib/chat/stream/DirectChatSession`
Expected: FAIL, because `./DirectChatSession` does not exist.

- [ ] **Step 7: Write the session**

Create `src/lib/chat/stream/DirectChatSession.ts`:

```typescript
import type { ChatAuth, ChatTokenResult } from '../auth-coordinator'
import type { AccessCheck } from '../direct-http'
import type { ChatSocketOptions } from './ChatSession'
import type { ChatTransportSendRequest, ChatTransportSession } from './ChatTransportSession'
import {
  buildDirectChatWsUrl,
  buildDirectResumeFrame,
  checkDirectClientFrame,
  classifyDirectClose,
  parseResumeBegin,
  parseResumeComplete,
  parseSessionReady,
  terminalResumeSeq,
  type DirectCloseAction,
  type ResumeCompleteFrame,
} from './direct-frames'
import type { ChatStreamEvent } from './events'
import { buildWorkerTurnFrame, isOutboundTextEcho, workerFrameToEvent, type WorkerTurnFrame } from './worker-frames'

export type ChatTurnErrorKind = 'retryable' | 'auth' | 'unavailable' | 'invalid' | 'closed' | 'config'

/** A turn that ended with no answer. The kind tells the chat screen what to offer. */
export class ChatTurnError extends Error {
  readonly kind: ChatTurnErrorKind

  constructor(kind: ChatTurnErrorKind, message: string) {
    super(message)
    this.name = 'ChatTurnError'
    this.kind = kind
  }
}

export interface AppLifecycle {
  isForeground(): boolean
  subscribe(listener: (foreground: boolean) => void): () => void
}

export interface DirectChatSessionDeps {
  /** HTTPS origin of the Worker, from EXPO_PUBLIC_CHAT_API_URL. */
  origin: string
  chatId: string
  userId: string
  auth: ChatAuth
  createWebSocket: (url: string, protocols?: string | string[], options?: ChatSocketOptions) => WebSocket
  makeTurnId: () => string
  /** GET /v1/chat/access with the token of the failed upgrade. */
  checkAccess: (chatId: string, token: string) => Promise<AccessCheck>
  /** resume_seq of a new history get. The session uses it once after invalid_cursor. */
  fetchResumeSeq: (chatId: string) => Promise<number>
  lifecycle?: AppLifecycle
  onAuthFailed?: () => void
  onChatIdChange?: (oldId: string, newId: string) => void
  random?: () => number
  now?: () => number
  /** Structured events only. Never pass a token, a header, or a frame body. */
  log?: (event: string, fields: Record<string, unknown>) => void
}

export const SETUP_DEADLINE_MS = 15_000
export const RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 5000]
export const TURN_TIMEOUT_MS = 180_000
export const RENEW_BEFORE_EXPIRY_MS = 60_000
export const RENEW_JITTER_MS = 10_000
export const MIN_RENEW_DELAY_MS = 10_000

const SOCKET_OPEN = 1

const FAILED_TURN_TEXT = 'The answer could not be completed. Send your message again.'
const RETRY_TEXT = 'Could not reach the chat. Check your connection and try again.'
const TIMEOUT_TEXT = 'The answer took too long. Try again.'
const UNAVAILABLE_TEXT = 'This conversation is not available.'
const SIGN_IN_TEXT = 'Sign in again to continue.'
const INVALID_TEXT = 'The chat did not accept this message.'
const PROTOCOL_TEXT = 'This app version cannot read the chat server. Update the app.'
const CLOSED_TEXT = 'ChatSession closed during turn'

interface Connection {
  socket: WebSocket | null
  token: string | null
  phase: 'token' | 'handshake' | 'resuming' | 'ready'
  opened: boolean
  expiresAt: number | null
  connectionId: string | null
  setupTimer: ReturnType<typeof setTimeout> | null
  renewTimer: ReturnType<typeof setTimeout> | null
  startedAt: number
}

interface OpenTurn {
  id: string
  frame: WorkerTurnFrame
  onEvent: (event: ChatStreamEvent) => void
  resolve: () => void
  reject: (error: Error) => void
  /** Texts of the user row, used to drop its echo while its seq is not known. */
  echoTexts: Map<string, number>
  /** Seq of the user row of this turn, from turn_begin or the first echo. */
  triggerSeq: number | null
  timer: ReturnType<typeof setTimeout> | null
}

/** One recovery cycle ends at the next resume_complete. */
interface RecoveryCycle {
  attempt: number
  refreshUsed: boolean
  diagnosed: boolean
  cursorReloaded: boolean
}

function freshCycle(): RecoveryCycle {
  return { attempt: 0, refreshUsed: false, diagnosed: false, cursorReloaded: false }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function textCounts(frame: WorkerTurnFrame): Map<string, number> {
  const counts = new Map<string, number>()
  if (frame.type !== 'user_msg') return counts
  for (const block of frame.content) {
    if (block.type === 'text') counts.set(block.text, (counts.get(block.text) ?? 0) + 1)
  }
  return counts
}

/**
 * Chat session on the Worker direct route (spec 1 sections 6, 8 and 9).
 * One socket at a time. The Connection object is the generation guard:
 * a callback of a replaced or closed socket finds `this.conn !== conn` and does nothing.
 */
export class DirectChatSession implements ChatTransportSession {
  chatId: string
  private readonly deps: DirectChatSessionDeps
  private readonly userId: string
  private readonly now: () => number
  private readonly random: () => number
  private readonly unsubscribe: (() => void) | null
  private readonly sentTurnIds = new Set<string>()
  private conn: Connection | null = null
  private turn: OpenTurn | null = null
  private cycle: RecoveryCycle = freshCycle()
  private stableSeq = 0
  private closed = false
  private foreground: boolean
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectDue = false

  constructor(deps: DirectChatSessionDeps) {
    this.deps = deps
    this.chatId = deps.chatId
    this.userId = deps.userId
    this.now = deps.now ?? Date.now
    this.random = deps.random ?? Math.random
    this.foreground = deps.lifecycle?.isForeground() ?? true
    this.unsubscribe = deps.lifecycle?.subscribe(foreground => {
      if (foreground) this.onForeground()
      else this.onBackground()
    }) ?? null
  }

  get isOpen(): boolean { return this.conn?.socket?.readyState === SOCKET_OPEN }
  get isClosed(): boolean { return this.closed }
  get inFlight(): boolean { return this.turn !== null }
  /** The stable resume cursor. Only resume_seq values move it. */
  get confirmedSeq(): number { return this.stableSeq }

  preconnect(lastSeq = 0): void {
    if (this.closed) return
    if (lastSeq > this.stableSeq) this.stableSeq = lastSeq
    if (this.conn || this.turn) return
    void this.connect()
  }

  send(request: ChatTransportSendRequest, onEvent: (event: ChatStreamEvent) => void): Promise<void> {
    if (this.closed) return Promise.reject(new ChatTurnError('closed', 'ChatSession is closed'))
    if (this.turn) return Promise.reject(new Error('ChatSession: send called while a turn is in flight'))
    const id = request.turnId ?? this.deps.makeTurnId()
    const frame = buildWorkerTurnFrame({ turnId: id, messages: request.messages })
    const problem = checkDirectClientFrame(frame)
    if (problem) return Promise.reject(new ChatTurnError('invalid', problem))
    if (request.lastSeq > this.stableSeq) this.stableSeq = request.lastSeq

    return new Promise<void>((resolve, reject) => {
      const turn: OpenTurn = { id, frame, onEvent, resolve, reject, echoTexts: textCounts(frame), triggerSeq: null, timer: null }
      this.turn = turn
      this.cycle = freshCycle()
      this.armTurnTimer(turn)
      if (request.emitChatMeta) onEvent({ type: 'chat_meta', chat_id: this.chatId, version: request.lastSeq, title: null })

      const conn = this.conn
      if (!conn) {
        void this.connect()
      } else if (conn.phase === 'ready' && this.sentTurnIds.has(id)) {
        // A retry of a turn that went out before: ask the server for its status on a new socket.
        this.replaceConnection(conn, 'resume_turn')
      } else if (conn.phase === 'ready') {
        this.sendTurn(conn, turn)
      }
      // A socket in setup asks for the turn status at resume_complete.
    })
  }

  abort(): void {
    const turn = this.turn
    if (!turn) return
    this.endTurn(turn)
    turn.reject(new Error('ChatSession turn aborted'))
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.unsubscribe?.()
    this.clearReconnectTimer()
    const conn = this.conn
    if (conn) this.dropConnection(conn, 'client_close')
    this.failTurn(new ChatTurnError('closed', CLOSED_TEXT))
  }

  private log(event: string, fields: Record<string, unknown> = {}): void {
    this.deps.log?.(event, { chat_id: this.chatId, connection_id: this.conn?.connectionId ?? null, ...fields })
  }

  private async connect(): Promise<void> {
    if (this.closed) return
    if (!this.foreground) {
      if (this.turn) this.reconnectDue = true
      return
    }
    this.clearReconnectTimer()
    const conn: Connection = {
      socket: null,
      token: null,
      phase: 'token',
      opened: false,
      expiresAt: null,
      connectionId: null,
      setupTimer: null,
      renewTimer: null,
      startedAt: this.now(),
    }
    this.conn = conn
    const result = await this.deps.auth.token(this.userId)
    if (this.conn !== conn || this.closed) return
    if (result.kind !== 'token') {
      this.conn = null
      this.onTokenFailure(result)
      return
    }
    conn.token = result.token
    let socket: WebSocket
    try {
      socket = this.deps.createWebSocket(
        buildDirectChatWsUrl(this.deps.origin, this.chatId),
        undefined,
        { headers: { Authorization: `Bearer ${result.token}` } },
      )
    } catch {
      this.conn = null
      this.scheduleRetry(null)
      return
    }
    conn.socket = socket
    conn.phase = 'handshake'
    conn.setupTimer = setTimeout(() => {
      if (this.conn !== conn) return
      this.log('chat_direct.setup_timeout')
      this.lose(conn, { kind: 'transient' })
    }, SETUP_DEADLINE_MS)
    socket.onopen = () => {
      if (this.conn === conn) conn.opened = true
    }
    socket.onmessage = (event: MessageEvent) => {
      if (this.conn === conn) this.onMessage(conn, event.data)
    }
    socket.onerror = () => { /* onclose decides */ }
    socket.onclose = (event: CloseEvent) => {
      if (this.conn !== conn) return
      this.lose(conn, classifyDirectClose(event?.code, event?.reason))
    }
  }

  private onTokenFailure(result: Exclude<ChatTokenResult, { kind: 'token' }>): void {
    if (result.kind === 'unavailable') {
      this.scheduleRetry(null)
      return
    }
    if (result.kind === 'signed_out') {
      this.deps.onAuthFailed?.()
      this.failTurn(new ChatTurnError('auth', SIGN_IN_TEXT))
      return
    }
    // wrong_user: the account changed. ChatProvider closes this session.
    this.failTurn(new ChatTurnError('closed', CLOSED_TEXT))
  }

  private onMessage(conn: Connection, data: unknown): void {
    if (typeof data !== 'string') return
    let parsed: unknown
    try {
      parsed = JSON.parse(data)
    } catch {
      return
    }
    if (!isRecord(parsed) || typeof parsed.type !== 'string') return
    const frame = parsed
    if (frame.type === 'error') {
      this.onErrorFrame(conn, frame)
      return
    }
    if (conn.phase === 'handshake') {
      this.onHandshakeFrame(conn, frame)
      return
    }
    if (frame.type === 'chat_meta') {
      this.onChatMeta(frame)
      return
    }
    if (conn.phase === 'resuming') this.onResumeFrame(conn, frame)
    else if (conn.phase === 'ready') this.onLiveFrame(frame)
  }

  private onHandshakeFrame(conn: Connection, frame: Record<string, unknown>): void {
    if (frame.type !== 'session_ready') return
    const ready = parseSessionReady(frame)
    if (!ready) {
      this.protocolFailure(conn)
      return
    }
    conn.expiresAt = ready.expires_at
    conn.connectionId = ready.connection_id
    conn.phase = 'resuming'
    this.scheduleRenewal(conn)
    const turn = this.turn
    if (turn && turn.triggerSeq === null) turn.echoTexts = textCounts(turn.frame)
    this.sendJson(conn, buildDirectResumeFrame(this.stableSeq, turn ? turn.id : null))
  }

  private onResumeFrame(conn: Connection, frame: Record<string, unknown>): void {
    if (frame.type === 'resume_begin') {
      const begin = parseResumeBegin(frame)
      if (!begin) {
        this.protocolFailure(conn)
        return
      }
      this.turn?.onEvent({ type: 'rebuild', after_seq: begin.after_seq })
      return
    }
    if (frame.type === 'resume_complete') {
      const complete = parseResumeComplete(frame)
      if (!complete) {
        this.protocolFailure(conn)
        return
      }
      this.onResumeComplete(conn, complete)
      return
    }
    // Replay content. It does not reset the turn timer.
    if (this.turn) this.forwardContent(this.turn, frame, false)
  }

  private onResumeComplete(conn: Connection, complete: ResumeCompleteFrame): void {
    this.clearTimer(conn.setupTimer)
    conn.setupTimer = null
    conn.phase = 'ready'
    this.stableSeq = complete.resume_seq
    this.cycle = freshCycle()
    const turn = this.turn
    const status = turn && complete.turn?.turn_id === turn.id ? complete.turn.status : 'not_found'
    this.log('chat_direct.ready', {
      setup_ms: this.now() - conn.startedAt,
      resume_seq: complete.resume_seq,
      turn_status: turn ? status : null,
    })
    if (!turn) return
    switch (status) {
      case 'not_found':
        this.sendTurn(conn, turn)
        return
      case 'pending':
      case 'running':
        return
      case 'completed':
      case 'waiting_input':
        turn.onEvent({ type: 'done', version: this.stableSeq })
        this.finishTurn(turn)
        return
      case 'failed':
        turn.onEvent({ type: 'error', message: FAILED_TURN_TEXT, recoverable: false })
        this.finishTurn(turn)
        return
    }
  }

  private onLiveFrame(frame: Record<string, unknown>): void {
    const turn = this.turn
    if (!turn) return
    if (frame.type === 'turn_begin') {
      if (frame.turn_id === turn.id && typeof frame.seq === 'number') turn.triggerSeq = frame.seq
      this.armTurnTimer(turn)
      return
    }
    if (frame.type === 'turn_end') {
      if (frame.turn_id !== turn.id) return
      const resumeSeq = terminalResumeSeq(frame)
      if (resumeSeq !== null) this.stableSeq = resumeSeq
      turn.onEvent({ type: 'done', version: this.stableSeq })
      this.finishTurn(turn)
      return
    }
    this.forwardContent(turn, frame, true)
  }

  private forwardContent(turn: OpenTurn, frame: Record<string, unknown>, live: boolean): void {
    const seq = typeof frame.seq === 'number' ? frame.seq : undefined
    if (seq !== undefined && seq === turn.triggerSeq) return
    if (turn.triggerSeq === null && isOutboundTextEcho(frame, turn.echoTexts)) {
      if (seq !== undefined) turn.triggerSeq = seq
      return
    }
    const event = workerFrameToEvent(frame)
    if (!event || event.type === 'error' || event.type === 'chat_meta') return
    if (live) this.armTurnTimer(turn)
    if ((event.type === 'text' || event.type === 'reasoning') && seq !== undefined) turn.onEvent({ ...event, seq })
    else turn.onEvent(event)
  }

  private onChatMeta(frame: Record<string, unknown>): void {
    if (typeof frame.chat_id !== 'string') return
    if (frame.chat_id !== this.chatId) {
      const oldId = this.chatId
      this.chatId = frame.chat_id
      this.deps.onChatIdChange?.(oldId, frame.chat_id)
    }
    const event = workerFrameToEvent(frame)
    if (event && this.turn) this.turn.onEvent(event)
  }

  private onErrorFrame(conn: Connection, frame: Record<string, unknown>): void {
    const code = typeof frame.code === 'string' ? frame.code : ''
    const turn = this.turn
    if (turn && typeof frame.turn_id === 'string' && frame.turn_id !== turn.id) return
    if (code === 'invalid_cursor') {
      void this.reloadCursor(conn)
      return
    }
    if (code === 'unknown_chat' || code === 'not_owner') {
      this.dropConnection(conn, 'unavailable')
      this.failTurn(new ChatTurnError('unavailable', UNAVAILABLE_TEXT))
      return
    }
    if (!turn) return
    const event = workerFrameToEvent(frame)
    if (event) turn.onEvent(event)
    this.finishTurn(turn)
  }

  private async reloadCursor(conn: Connection): Promise<void> {
    this.dropConnection(conn, 'invalid_cursor')
    if (this.cycle.cursorReloaded) {
      this.failTurn(new ChatTurnError('retryable', RETRY_TEXT))
      return
    }
    this.cycle.cursorReloaded = true
    const turn = this.turn
    let seq: number
    try {
      seq = await this.deps.fetchResumeSeq(this.chatId)
    } catch {
      if (this.turn === turn) this.scheduleRetry(null)
      return
    }
    if (this.closed || this.turn !== turn || this.conn) return
    this.stableSeq = seq
    void this.connect()
  }

  /** A loss that the app did not ask for. Spec 1 section 9, failure handling. */
  private lose(conn: Connection, action: DirectCloseAction): void {
    const opened = conn.opened
    const token = conn.token
    this.log('chat_direct.close', { category: action.kind, phase: conn.phase })
    this.dropConnection(conn, 'lost')
    if (!this.turn) return
    switch (action.kind) {
      case 'auth':
        void this.recoverAuth()
        return
      case 'unavailable':
        this.failTurn(new ChatTurnError('unavailable', UNAVAILABLE_TEXT))
        return
      case 'invalid':
        this.failTurn(new ChatTurnError('invalid', INVALID_TEXT))
        return
      case 'throttled':
        this.scheduleRetry(action.retryAfterMs)
        return
      case 'transient':
        if (!opened && !this.cycle.diagnosed && token) {
          void this.diagnose(token)
          return
        }
        this.scheduleRetry(null)
    }
  }

  /** A native socket hides the HTTP status of a failed upgrade. Ask the access route once per cycle. */
  private async diagnose(token: string): Promise<void> {
    this.cycle.diagnosed = true
    const turn = this.turn
    let check: AccessCheck
    try {
      check = await this.deps.checkAccess(this.chatId, token)
    } catch {
      check = { kind: 'retry' }
    }
    if (this.closed || this.turn !== turn || this.conn) return
    this.log('chat_direct.access_check', { result: check.kind })
    switch (check.kind) {
      case 'ok':
      case 'retry':
        this.scheduleRetry(null)
        return
      case 'auth':
        void this.recoverAuth()
        return
      case 'unavailable':
        this.failTurn(new ChatTurnError('unavailable', UNAVAILABLE_TEXT))
        return
      case 'throttled':
        this.scheduleRetry(check.retryAfterMs)
    }
  }

  /** At most one forced refresh in one recovery cycle. A second auth rejection shows sign-in. */
  private async recoverAuth(): Promise<void> {
    const turn = this.turn
    if (!turn) return
    if (this.cycle.refreshUsed) {
      this.deps.onAuthFailed?.()
      this.failTurn(new ChatTurnError('auth', SIGN_IN_TEXT))
      return
    }
    this.cycle.refreshUsed = true
    const result = await this.deps.auth.forceRefresh(this.userId)
    if (this.closed || this.turn !== turn || this.conn) return
    if (result.kind === 'token') {
      void this.connect()
      return
    }
    this.onTokenFailure(result)
  }

  private scheduleRetry(hintMs: number | null): void {
    if (!this.turn || this.closed) return
    if (this.cycle.attempt >= RETRY_DELAYS_MS.length) {
      this.log('chat_direct.retry_exhausted', { attempts: this.cycle.attempt })
      this.failTurn(new ChatTurnError('retryable', RETRY_TEXT))
      return
    }
    const base = hintMs ?? RETRY_DELAYS_MS[this.cycle.attempt] ?? 5000
    this.cycle.attempt++
    const delay = base + Math.floor(this.random() * base * 0.25)
    this.clearReconnectTimer()
    if (!this.foreground) {
      this.reconnectDue = true
      return
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.closed || !this.turn || this.conn) return
      void this.connect()
    }, delay)
  }

  private scheduleRenewal(conn: Connection): void {
    this.clearTimer(conn.renewTimer)
    conn.renewTimer = null
    if (conn.expiresAt === null) return
    const expiresMs = conn.expiresAt * 1000
    const renewAt = expiresMs - RENEW_BEFORE_EXPIRY_MS - Math.floor(this.random() * RENEW_JITTER_MS)
    const delay = Math.max(renewAt - this.now(), MIN_RENEW_DELAY_MS)
    // Too late to renew: the server closes with 4401 at expiry, and the auth recovery runs.
    if (this.now() + delay >= expiresMs) return
    conn.renewTimer = setTimeout(() => {
      conn.renewTimer = null
      if (this.conn !== conn || this.closed || conn.phase !== 'ready') return
      if (!this.foreground) return
      this.log('chat_direct.renew')
      this.replaceConnection(conn, 'renew')
    }, delay)
  }

  private onBackground(): void {
    this.foreground = false
    if (this.reconnectTimer) {
      this.clearReconnectTimer()
      this.reconnectDue = true
    }
    const conn = this.conn
    if (conn) {
      this.clearTimer(conn.renewTimer)
      conn.renewTimer = null
    }
  }

  private onForeground(): void {
    this.foreground = true
    if (this.closed) return
    const conn = this.conn
    if (this.reconnectDue) {
      this.reconnectDue = false
      if (!conn && this.turn) void this.connect()
      return
    }
    if (conn && conn.phase === 'ready' && conn.expiresAt !== null) {
      if (this.now() >= conn.expiresAt * 1000 - RENEW_BEFORE_EXPIRY_MS) this.replaceConnection(conn, 'renew')
      else this.scheduleRenewal(conn)
      return
    }
    if (!conn && this.turn) void this.connect()
  }

  private replaceConnection(conn: Connection, reason: string): void {
    this.dropConnection(conn, reason)
    void this.connect()
  }

  /** Closes the socket on purpose. Its later callbacks do nothing, because this.conn changes first. */
  private dropConnection(conn: Connection, reason: string): void {
    if (this.conn === conn) this.conn = null
    this.clearTimer(conn.setupTimer)
    this.clearTimer(conn.renewTimer)
    conn.setupTimer = null
    conn.renewTimer = null
    const socket = conn.socket
    conn.socket = null
    if (socket && socket.readyState <= SOCKET_OPEN) {
      try {
        socket.close(1000, reason)
      } catch {
        // The socket is already closing.
      }
    }
  }

  private protocolFailure(conn: Connection): void {
    this.log('chat_direct.protocol_error', { phase: conn.phase })
    this.dropConnection(conn, 'protocol_error')
    this.failTurn(new ChatTurnError('invalid', PROTOCOL_TEXT))
  }

  private sendTurn(conn: Connection, turn: OpenTurn): void {
    this.sentTurnIds.add(turn.id)
    this.sendJson(conn, turn.frame)
  }

  private sendJson(conn: Connection, value: unknown): void {
    try {
      conn.socket?.send(JSON.stringify(value))
    } catch {
      // onclose starts the recovery.
    }
  }

  private armTurnTimer(turn: OpenTurn): void {
    this.clearTimer(turn.timer)
    turn.timer = setTimeout(() => {
      if (this.turn !== turn) return
      this.log('chat_direct.turn_timeout')
      this.failTurn(new ChatTurnError('retryable', TIMEOUT_TEXT))
    }, TURN_TIMEOUT_MS)
  }

  private endTurn(turn: OpenTurn): void {
    if (this.turn === turn) this.turn = null
    this.clearTimer(turn.timer)
    turn.timer = null
    this.clearReconnectTimer()
    this.reconnectDue = false
  }

  private finishTurn(turn: OpenTurn): void {
    if (this.turn !== turn) return
    this.endTurn(turn)
    turn.resolve()
  }

  private failTurn(error: ChatTurnError): void {
    const turn = this.turn
    if (!turn) return
    this.endTurn(turn)
    turn.reject(error)
  }

  private clearReconnectTimer(): void {
    this.clearTimer(this.reconnectTimer)
    this.reconnectTimer = null
  }

  private clearTimer(timer: ReturnType<typeof setTimeout> | null): void {
    if (timer) clearTimeout(timer)
  }
}
```

- [ ] **Step 8: Run the tests and make sure they pass**

Run: `npx vitest run src/lib/chat/stream/DirectChatSession`
Expected: PASS (all tests in the three files).

- [ ] **Step 9: Typecheck, test, commit**

Run: `npm run typecheck && npm test`

```bash
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app add src/lib/chat/stream/ChatTransportSession.ts src/lib/chat/stream/DirectChatSession.ts src/lib/chat/stream/direct-test-kit.ts src/lib/chat/stream/DirectChatSession.handshake.test.ts src/lib/chat/stream/DirectChatSession.recovery.test.ts src/lib/chat/stream/DirectChatSession.lifecycle.test.ts
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app commit -m "Add DirectChatSession for the Worker direct route (spec 1 sections 6, 8, 9)."
```

---

### Task 8: Wire the transport into the app

**Files:**
- Create: `src/components/chat/chat-failure.ts`
- Test: `src/components/chat/chat-failure.test.ts`
- Create: `src/lib/app-lifecycle.ts`
- Modify: `src/lib/chat-types.ts` (`RetryTurn`, `ChatEntry.retryTurn`, `loadError` value `unavailable`, `ChatHistoryResponse.resume_seq`)
- Modify: `src/lib/chat/reduce-entry.ts` (`makeEmptyEntry` sets `retryTurn: null`)
- Modify: `src/lib/chat-api.ts`
- Modify: `src/components/chat/ChatProvider.tsx`
- Modify: `src/components/chat/ChatScreen.tsx`
- Modify: `README.md`, `CLAUDE.md` (how chat works, direct close codes)

**Interfaces:**
- Consumes: everything from Tasks 1 to 7.
- Produces:
  - `interface RetryTurn { turnId: string; messages: ChatMessage[] }`
  - `ChatEntry.retryTurn: RetryTurn | null`, `ChatEntry.loadError: 'not_found' | 'forbidden' | 'unavailable' | null`
  - `applyTurnFailure(entry: ChatEntry, error: unknown, retry: RetryTurn): ChatEntry`
  - `shouldForgetLastChat(error: unknown): boolean`
  - `loadErrorFor(error: unknown): 'not_found' | 'forbidden' | 'unavailable'`
  - `appLifecycle: AppLifecycle`
  - `chatApi.history(userId: string, token: string)` (was `history(token)`)
  - Chat context: `retryLastTurn: () => Promise<void>`

- [ ] **Step 1: Write the failing test**

Create `src/components/chat/chat-failure.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import type { ChatMessage, RetryTurn } from '../../lib/chat-types'
import { ChatHttpError } from '../../lib/chat/direct-http'
import { makeEmptyEntry } from '../../lib/chat/reduce-entry'
import { ChatTurnError } from '../../lib/chat/stream/DirectChatSession'
import { applyTurnFailure, loadErrorFor, shouldForgetLastChat } from './chat-failure'

const message: ChatMessage = { role: 'user', content: 'hi' }
const retry: RetryTurn = { turnId: 't1', messages: [message] }

describe('applyTurnFailure', () => {
  it('offers a retry with the same turn id for a retryable failure', () => {
    expect(applyTurnFailure(makeEmptyEntry(), new ChatTurnError('retryable', 'x'), retry).retryTurn).toEqual(retry)
  })

  it('marks the chat unavailable and offers no retry for an unavailable chat', () => {
    const entry = applyTurnFailure(makeEmptyEntry(), new ChatTurnError('unavailable', 'x'), retry)
    expect({ retryTurn: entry.retryTurn, loadError: entry.loadError }).toEqual({ retryTurn: null, loadError: 'not_found' })
  })

  it.each(['auth', 'invalid', 'closed', 'config'] as const)('offers no retry for %s', kind => {
    const start = { ...makeEmptyEntry(), retryTurn: retry }
    expect(applyTurnFailure(start, new ChatTurnError(kind, 'x'), retry).retryTurn).toBeNull()
  })

  it('changes nothing for a legacy error', () => {
    const start = makeEmptyEntry()
    expect(applyTurnFailure(start, new Error('legacy'), retry)).toBe(start)
  })
})

describe('shouldForgetLastChat', () => {
  it('keeps the last chat on a retryable error', () => {
    expect(shouldForgetLastChat(new ChatHttpError(503, 'direct_disabled', true))).toBe(false)
    expect(shouldForgetLastChat(new ChatHttpError(0, 'network_error', true))).toBe(false)
  })

  it('forgets it when the chat is not found or not allowed', () => {
    expect(shouldForgetLastChat(new ChatHttpError(404, 'chat_not_found', false))).toBe(true)
    expect(shouldForgetLastChat(new ChatHttpError(403, 'not_owner', false))).toBe(true)
  })

  it('keeps the legacy behavior: any other error forgets it', () => {
    expect(shouldForgetLastChat(Object.assign(new Error('Chat API error: 500'), { status: 500 }))).toBe(true)
  })
})

describe('loadErrorFor', () => {
  it('maps errors to the load error of the chat screen', () => {
    expect(loadErrorFor(new ChatHttpError(0, 'network_error', true))).toBe('unavailable')
    expect(loadErrorFor(new ChatHttpError(404, 'chat_not_found', false))).toBe('not_found')
    expect(loadErrorFor(Object.assign(new Error('x'), { status: 403 }))).toBe('forbidden')
    expect(loadErrorFor(new Error('x'))).toBe('not_found')
  })
})
```

- [ ] **Step 2: Run the test and make sure it fails**

Run: `npx vitest run src/components/chat/chat-failure.test.ts`
Expected: FAIL, because `./chat-failure` does not exist.

- [ ] **Step 3: Change the types**

In `src/lib/chat-types.ts`:

1. Add after `interface ChatMessage`:

```typescript
/** A turn that the user can send again with the same turn id (spec 1 section 9). */
export interface RetryTurn {
  turnId: string
  messages: ChatMessage[]
}
```

2. In `interface ChatHistoryResponse`, after `version: number`, add `resume_seq?: number`.
3. In `interface ChatEntry`, change `loadError: 'not_found' | 'forbidden' | null` to `loadError: 'not_found' | 'forbidden' | 'unavailable' | null`, and add `retryTurn: RetryTurn | null` after `pendingToolUseId`.

In `src/lib/chat/reduce-entry.ts`, in `makeEmptyEntry()`, add `retryTurn: null,` after `pendingToolUseId: null,`.

- [ ] **Step 4: Write the failure helpers**

Create `src/components/chat/chat-failure.ts`:

```typescript
import type { ChatEntry, RetryTurn } from '../../lib/chat-types'
import { ChatHttpError } from '../../lib/chat/direct-http'
import { ChatTurnError } from '../../lib/chat/stream/DirectChatSession'

/** What a failed turn changes in the chat entry (spec 1 section 9, failure handling). */
export function applyTurnFailure(entry: ChatEntry, error: unknown, retry: RetryTurn): ChatEntry {
  if (!(error instanceof ChatTurnError)) return entry
  if (error.kind === 'retryable') return { ...entry, retryTurn: retry }
  if (error.kind === 'unavailable') return { ...entry, retryTurn: null, loadError: 'not_found' }
  return { ...entry, retryTurn: null }
}

/** The app forgets the saved last chat only when the server says that the chat is not there. */
export function shouldForgetLastChat(error: unknown): boolean {
  if (error instanceof ChatHttpError) return error.status === 403 || error.status === 404
  return true
}

function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== 'object' || !('status' in error)) return undefined
  return typeof error.status === 'number' ? error.status : undefined
}

export function loadErrorFor(error: unknown): 'not_found' | 'forbidden' | 'unavailable' {
  if (error instanceof ChatHttpError && error.retryable) return 'unavailable'
  return statusOf(error) === 403 ? 'forbidden' : 'not_found'
}
```

- [ ] **Step 5: Run the test and make sure it passes**

Run: `npx vitest run src/components/chat/chat-failure.test.ts`
Expected: PASS (11 tests).

- [ ] **Step 6: Add the app lifecycle source**

Create `src/lib/app-lifecycle.ts`:

```typescript
import { AppState, type AppStateStatus } from 'react-native'
import type { AppLifecycle } from './chat/stream/DirectChatSession'

function isForeground(state: AppStateStatus): boolean {
  return state !== 'background'
}

/** Foreground and background changes for the direct chat socket (spec 1 section 9). */
export const appLifecycle: AppLifecycle = {
  isForeground: () => isForeground(AppState.currentState),
  subscribe: listener => {
    let last = isForeground(AppState.currentState)
    const subscription = AppState.addEventListener('change', state => {
      const next = isForeground(state)
      if (next === last) return
      last = next
      listener(next)
    })
    return () => subscription.remove()
  },
}
```

- [ ] **Step 7: Choose the transport in `chat-api.ts`**

In `src/lib/chat-api.ts`:

1. Add these imports:

```typescript
import { isAuthRetryableFetchError, type AuthError, type Session } from '@supabase/supabase-js'
import { appLifecycle } from './app-lifecycle'
import { createChatAuth, type AuthSource, type AuthSourceResult } from './chat/auth-coordinator'
import { ChatHttpError, createDirectChatHttp } from './chat/direct-http'
import { resolveChatTransport } from './chat/transport-config'
import { ChatTurnError, DirectChatSession } from './chat/stream/DirectChatSession'
```

2. After `setChatAuthFailedHandler`, add:

```typescript
/** Spec 1 section 11: one value selects one transport for the socket, the list and the get. */
const chatTransport = resolveChatTransport({
  chatApiUrl: process.env.EXPO_PUBLIC_CHAT_API_URL,
  apiBase: apiBase(),
  isDev: typeof __DEV__ !== 'undefined' && __DEV__,
})
if (chatTransport.kind === 'invalid') console.error('chat_transport.invalid', { reason: chatTransport.reason })

function fromSupabase(session: Session | null, error: AuthError | null): AuthSourceResult {
  if (session) {
    return {
      kind: 'session',
      session: { userId: session.user.id, accessToken: session.access_token, expiresAt: session.expires_at ?? 0 },
    }
  }
  if (error && isAuthRetryableFetchError(error)) return { kind: 'unavailable' }
  return { kind: 'signed_out' }
}

const supabaseAuthSource: AuthSource = {
  async getSession() {
    const { data, error } = await supabase.auth.getSession()
    return fromSupabase(data.session, error)
  },
  async refreshSession() {
    const { data, error } = await supabase.auth.refreshSession()
    return fromSupabase(data.session, error)
  },
}

const chatAuth = createChatAuth(supabaseAuthSource)

const directHttp = chatTransport.kind === 'direct'
  ? createDirectChatHttp({
      origin: chatTransport.origin,
      auth: chatAuth,
      fetch: (url, init) => fetch(url, init),
      onAuthFailed: () => { onChatAuthFailed?.() },
    })
  : null

/** An invalid EXPO_PUBLIC_CHAT_API_URL makes chat unavailable. It never falls back to Railway. */
class UnavailableChatSession implements ChatTransportSession {
  readonly isOpen = false
  readonly isClosed = false
  readonly inFlight = false
  readonly confirmedSeq = 0
  send(): Promise<void> {
    return Promise.reject(new ChatTurnError('config', 'Chat is not set up in this build.'))
  }
  abort(): void {}
  close(): void {}
}

function misconfigured(): ChatHttpError {
  return new ChatHttpError(0, 'chat_misconfigured', false)
}
```

3. Replace `makeSession` with:

```typescript
function makeSession(chatId: string, userId: string, authToken?: string | null): ChatTransportSession {
  const onChatIdChange = (oldId: string, newId: string) => {
    const oldKey = sessionKey(userId, oldId)
    const newKey = sessionKey(userId, newId)
    const existing = sessions.get(oldKey)
    if (existing) {
      sessions.delete(oldKey)
      sessions.set(newKey, existing)
    }
  }
  if (chatTransport.kind === 'invalid') return new UnavailableChatSession()
  if (chatTransport.kind === 'direct' && directHttp) {
    const http = directHttp
    return new DirectChatSession({
      origin: chatTransport.origin,
      chatId,
      userId,
      auth: chatAuth,
      createWebSocket: createChatSocket,
      makeTurnId: () => Crypto.randomUUID(),
      checkAccess: (id, token) => http.access(id, token),
      fetchResumeSeq: async id => (await http.get(userId, id)).resume_seq,
      lifecycle: appLifecycle,
      onAuthFailed: () => { onChatAuthFailed?.() },
      onChatIdChange,
      log: (event, fields) => { console.info(event, fields) },
    })
  }
  return new ChatSession({
    apiBase: apiBase(),
    chatId,
    userId,
    authToken,
    createWebSocket: createChatSocket,
    makeTurnId: () => Crypto.randomUUID(),
    refreshAuthToken: async () => {
      const { data } = await supabase.auth.getSession()
      return data.session?.access_token ?? null
    },
    forceRefreshAuthToken: async () => {
      const { data, error } = await supabase.auth.refreshSession()
      if (error || !data.session) return null
      return data.session.access_token
    },
    onAuthFailed: () => { onChatAuthFailed?.() },
    onChatIdChange,
  })
}
```

4. In `chatApi.preconnect`, change the `instanceof` check to:

```typescript
    if (session instanceof ChatSession || session instanceof DirectChatSession) session.preconnect(lastSeq)
```

5. Replace `chatApi.get` and `chatApi.history` with:

```typescript
  /** Legacy: POST /chat/get with the bearer token. Direct: POST /v1/chat/get with only chat_id. */
  get: async (chat_id: string, user_id: string, _version?: number, token?: string | null): Promise<ChatHistoryResponse> => {
    if (chatTransport.kind === 'invalid') throw misconfigured()
    if (directHttp) return directHttp.get(user_id, chat_id)
    return chatPost<ChatHistoryResponse>('/chat/get', { chat_id, user_id }, token || undefined)
  },

  history: async (userId: string, token: string): Promise<HistoryResponse> => {
    if (chatTransport.kind === 'invalid') throw misconfigured()
    if (directHttp) return directHttp.history(userId)
    return chatGet<HistoryResponse>('/chat/history', token)
  },
```

- [ ] **Step 8: Change `ChatProvider.tsx`**

1. Import the helpers:

```typescript
import { applyTurnFailure, loadErrorFor, shouldForgetLastChat } from './chat-failure'
```

2. In `resyncOn409`, in the `init` effect, and in `switchConversation`, set `version: decoded.resumeSeq` in place of `version: decoded.version`. The entry version is the resume cursor.
3. In the `init` effect, change `chatApi.history(token)` to `chatApi.history(user.id, token)`. Change the catch of the last-chat get to:

```typescript
          } catch (error: unknown) {
            if (shouldForgetLastChat(error)) await forgetLastActiveChat()
          }
```

4. In `switchConversation`, change the catch to:

```typescript
    } catch (error: unknown) {
      setEntry(chatId, { ...makeEmptyEntry(), loadError: loadErrorFor(error) })
    }
```

5. In `runTurn`, add `turnId: uiTurnId,` to the object passed to `session.send`. Change the catch to:

```typescript
    } catch (err) {
      stampCursor(expectedChatId, session)
      updateEntry(expectedChatId, entry => applyTurnFailure(entry, err, { turnId: uiTurnId, messages: outboundMessages }))
      const resynced = await resyncOn409(err, expectedChatId, userId, getToken(), updateEntry)
      return { chatId: expectedChatId, ok: resynced }
    }
```

6. In `sendMessageToChat` and in `submitToolUse`, the first `updateEntry` that sets `isStreaming: true` also sets `retryTurn: null`.
7. Add `retryLastTurn: () => Promise<void>` to `ChatContextType`. Add this callback after `submitMcqAnswers`, and add it to the context value and its dependency list:

```typescript
  /** Spec 1 section 9: send the failed turn again with the same turn id, so the server can dedupe it. */
  const retryLastTurn = useCallback(async () => {
    const chatId = activeChatId
    const userId = currentUserId()
    if (!chatId || !userId) return
    const entry = chats.get(chatId)
    const retry = entry?.retryTurn
    if (!entry || !retry || entry.isStreaming) return
    const isRetried = (message: ChatMessage) => message.turn_id === retry.turnId
      && (message.role === 'user' || message.role === 'tool_use')
    updateEntry(chatId, current => ({
      ...current,
      isStreaming: true,
      retryTurn: null,
      messages: current.messages.map(message => isRetried(message) ? { ...message, status: 'sending' } : message),
    }))
    const { chatId: finalChatId, ok } = await runTurn(chatId, userId, retry.messages, entry.version, retry.turnId, {
      emitChatMeta: false,
    })
    updateEntry(finalChatId, current => ({
      ...current,
      isStreaming: false,
      messages: current.messages.map(message => isRetried(message) ? { ...message, status: ok ? 'sent' : 'error' } : message),
    }))
  }, [activeChatId, chats, currentUserId, runTurn, updateEntry])
```

- [ ] **Step 9: Change `ChatScreen.tsx`**

1. Add `retryLastTurn` to the `useChatContext()` destructuring.
2. Above `function ChatTool`, add:

```typescript
const LOAD_ERROR_TEXT = {
  not_found: 'This conversation could not be found.',
  forbidden: 'You don’t have access to this conversation.',
  unavailable: 'This conversation could not load. Check your connection and try again.',
} as const
```

3. Replace the `loadError` text with `{LOAD_ERROR_TEXT[activeEntry.loadError]}`.
4. Replace the `lastUserFailed` block with:

```tsx
            {lastUserFailed ? (
              <View className="gap-2">
                <Text className="text-danger">Couldn't reach the advisor. Check your connection and try again.</Text>
                {activeEntry.retryTurn && !activeEntry.isStreaming ? (
                  <Button variant="secondary" size="sm" className="self-start" onPress={() => { void retryLastTurn() }}>
                    <Button.Label>Retry</Button.Label>
                  </Button>
                ) : null}
              </View>
            ) : null}
```

- [ ] **Step 10: Update the docs**

In `README.md`, section "How chat works", add after step 4:

```text
5. Direct chat (spec 1, off by default): when `EXPO_PUBLIC_CHAT_API_URL` is set, the app opens the socket on the kyaloonAI Worker (`/v1/chat/ws`) and reads the chat history there. The access token goes in the `Authorization` header, not in the subprotocol.
```

In `README.md` and `CLAUDE.md`, under the chat socket troubleshooting, add:

```text
- Direct chat closes with 4401: the token expired. The app refreshes it once and reconnects. A second 4401 shows sign-in.
- Direct chat closes with 4403: the chat belongs to another account. The app shows that the chat is not available.
- Direct chat closes with 1008 or 1009: the app sent a frame that the Worker does not accept. Check the message limits in spec 1 section 10.
```

- [ ] **Step 11: Typecheck, test, commit**

Run: `npm run typecheck && npm test`
Expected: both pass.

```bash
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app add src/components/chat/chat-failure.ts src/components/chat/chat-failure.test.ts src/lib/app-lifecycle.ts src/lib/chat-types.ts src/lib/chat/reduce-entry.ts src/lib/chat-api.ts src/components/chat/ChatProvider.tsx src/components/chat/ChatScreen.tsx README.md CLAUDE.md
git -C /Users/abhaygodara/Documents/Projects/kyaloon-app commit -m "Use the direct chat transport when EXPO_PUBLIC_CHAT_API_URL is set, with a Retry action (spec 1)."
```

---

### Task 9: Final checks

**Files:** none changed, unless a check fails.

- [ ] **Step 1: Run every check**

Run: `npm run typecheck && npm test && npx expo install --check`
Expected: all pass.

- [ ] **Step 2: Bundle the app for iOS with the direct value set**

Run: `EXPO_PUBLIC_CHAT_API_URL=https://chat.example.invalid npx expo export --platform ios --output-dir /tmp/kyaloon-export-check`
Expected: the export finishes with no error. This proves that Metro can bundle the new modules. It sends no request to the host.

- [ ] **Step 3: Scan the diff for secrets**

Run: `git -C /Users/abhaygodara/Documents/Projects/kyaloon-app diff main...HEAD | grep -nE "sb_secret_|sb_publishable_[A-Za-z0-9]|eyJ[A-Za-z0-9_-]{10,}|service_role|BEGIN [A-Z ]*PRIVATE KEY"`
Expected: no output.

- [ ] **Step 4: Review the whole branch**

Ask a fresh reviewer to read the spec, this plan and `git diff main...HEAD`. Fix each confirmed finding in its own commit.

- [ ] **Step 5: Hand off**

Do not push. Report the branch state to the owner and ask before `git push` and `gh pr create`.

## Not covered by this plan (spec 1 release gates)

- Real iOS staging runs: the bearer header on the native socket, `session_ready`, resume, and a failed-upgrade check (spec 1 section 14, "Native handshake").
- A real staged Supabase sign-in and refresh, and one real reconnect (spec 1 section 14).
- Every Worker-side row of the spec 1 test table.
- Spec 2: tool execution in the Worker and the public UI frame contract. Until spec 2 lands, a direct socket can show raw data-tool cards, because `workerFrameToEvent` turns every live `tool_use` into a card.

## Phase 1 split (owner decision, 2026-10-04)

- Phase 1 moves only the chat socket to the Worker (`/v1/chat/ws`). Chat HTTP (`/chat/get`, `/chat/history`) stays on the RealDose API.
- The Worker has no `/v1/chat/access` route in phase 1, so the app does not run the access check. An opaque upgrade failure takes the normal 1, 2, 5 second retry.
- `direct-http.ts` stays in the code for phase 2. Nothing calls it in phase 1.
- Worker plan: kyaloonAI `docs/superpowers/plans/2026-10-04-direct-chat-ws-phase-1.md`.
