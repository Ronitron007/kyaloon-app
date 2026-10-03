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
  /** GET /v1/chat/access with the token of the failed upgrade. Phase 2 only. */
  checkAccess?: (chatId: string, token: string) => Promise<AccessCheck>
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
  /** after_seq of resume_begin. The rebuild waits for resume_complete. */
  rebuildAfter: number | null
  /** Replayed rows. They wait for resume_complete, which says whether they belong to the open turn. */
  replay: Array<Record<string, unknown>>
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
      rebuildAfter: null,
      replay: [],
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
    this.armSetupTimer(conn)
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
      conn.rebuildAfter = begin.after_seq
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
    // Replay content waits for resume_complete. A preconnect without a turn drops it.
    if (this.turn) conn.replay.push(frame)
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
    const replay = conn.replay
    conn.replay = []
    if (!turn) return
    if (conn.rebuildAfter !== null) turn.onEvent({ type: 'rebuild', after_seq: conn.rebuildAfter })
    if (status === 'not_found') {
      // The server has no trigger for this turn, so no replayed row is part of it.
      if (replay.length > 0) this.log('chat_direct.replay_not_for_turn', { frames: replay.length })
    } else {
      // Replay content does not reset the turn timer.
      for (const frame of replay) this.forwardContent(turn, frame, false)
    }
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
        if (!opened && !this.cycle.diagnosed && token && this.deps.checkAccess) {
          void this.diagnose(token)
          return
        }
        this.scheduleRetry(null)
    }
  }

  /** A native socket hides the HTTP status of a failed upgrade. Ask the access route once per cycle. */
  private async diagnose(token: string): Promise<void> {
    const checkAccess = this.deps.checkAccess
    if (checkAccess === undefined) {
      this.scheduleRetry(null)
      return
    }
    this.cycle.diagnosed = true
    const turn = this.turn
    let check: AccessCheck
    try {
      check = await checkAccess(this.chatId, token)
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
      this.clearTimer(conn.setupTimer)
      conn.renewTimer = null
      conn.setupTimer = null
    }
    // A suspended app reads no frames. The turn and setup limits count foreground time only.
    const turn = this.turn
    if (turn) {
      this.clearTimer(turn.timer)
      turn.timer = null
    }
  }

  private onForeground(): void {
    this.foreground = true
    if (this.closed) return
    if (this.turn) this.armTurnTimer(this.turn)
    const conn = this.conn
    if (conn?.socket && conn.phase !== 'ready' && conn.setupTimer === null) this.armSetupTimer(conn)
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

  private armSetupTimer(conn: Connection): void {
    this.clearTimer(conn.setupTimer)
    conn.setupTimer = setTimeout(() => {
      conn.setupTimer = null
      if (this.conn !== conn) return
      this.log('chat_direct.setup_timeout')
      this.lose(conn, { kind: 'transient' })
    }, SETUP_DEADLINE_MS)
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
