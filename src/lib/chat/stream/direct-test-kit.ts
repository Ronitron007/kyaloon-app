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
export async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0)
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
