import type { ChatStreamEvent } from './events'
import type { ChatTransportSession, ChatTransportSendRequest } from './ChatTransportSession'
import {
  buildWorkerChatWsUrl,
  buildWorkerTurnFrame,
  workerFrameToEvent,
  isOutboundTextEcho,
} from './worker-frames'

export interface ChatSocketOptions {
  headers?: Record<string, string>
}

export interface ChatSessionDeps {
  apiBase: string
  chatId: string
  userId: string
  authToken?: string | null
  onChatIdChange?: (oldId: string, newId: string) => void
  createWebSocket?: (url: string, protocols?: string | string[], options?: ChatSocketOptions) => WebSocket
  makeTurnId?: () => string
  /** Called before every new socket, including reconnect. Return the current access token. */
  refreshAuthToken?: () => Promise<string | null | undefined>
  /** Called once, before the auth retry. Return a newly issued access token. */
  forceRefreshAuthToken?: () => Promise<string | null | undefined>
  /** Called when the auth retry also fails. The app shows the sign-in screen. */
  onAuthFailed?: () => void
  socketOptions?: ChatSocketOptions
}

const AUTH_MISMATCH_MESSAGES = new Set([
  'authentication required',
  'user_id does not match authenticated user',
])

export class ChatSession implements ChatTransportSession {
  public chatId: string
  private readonly apiBase: string
  private readonly userId: string
  private authToken: string | null
  private readonly onChatIdChange?: (oldId: string, newId: string) => void
  private readonly createWebSocketFn: (url: string, protocols?: string | string[], options?: ChatSocketOptions) => WebSocket
  private readonly makeTurnIdFn: () => string
  private readonly refreshAuthToken?: () => Promise<string | null | undefined>
  private readonly forceRefreshAuthToken?: () => Promise<string | null | undefined>
  private readonly onAuthFailed?: () => void
  private readonly socketOptions?: ChatSocketOptions

  private socket: WebSocket | null = null
  private _isClosed = false
  private _inFlight = false
  private currentRejector: ((err: Error) => void) | null = null
  private resumeCompleteOnSocket = false

  /** Highest seq confirmed by block_end, tool_use, or a turn-matching turn_end. Deltas do not move this. */
  private resumeCursor = 0
  private sentinelWatchdogId: ReturnType<typeof setTimeout> | null = null
  private readonly SENTINEL_WATCHDOG_MS = 8_000
  /** Bookkeeping for seqs seen as deltas. Not the resume cursor. */
  private currentTurnStreamedSeqs = new Set<number>()
  private retryDelaysMs = [1000, 2000, 5000]
  private retryAttempt = 0
  private authMismatchRetryUsed = false
  private preconnectAuthRetry = false

  private readonly TURN_TIMEOUT_MS = 180_000
  private currentTurnTimeoutId: ReturnType<typeof setTimeout> | null = null

  private sessionOpenedAtMs: number = Date.now()
  private turnsServed = 0
  private currentTurnStartMs: number | null = null
  private currentTurnFirstDeltaMs: number | null = null
  private currentReconnectStartMs: number | null = null

  constructor(deps: ChatSessionDeps) {
    this.apiBase = deps.apiBase
    this.chatId = deps.chatId
    this.userId = deps.userId
    this.authToken = deps.authToken ?? null
    this.onChatIdChange = deps.onChatIdChange
    this.createWebSocketFn = deps.createWebSocket ?? ((url, protocols) => new WebSocket(url, protocols))
    this.makeTurnIdFn = deps.makeTurnId ?? (() => {
      throw new Error('ChatSession requires makeTurnId from expo-crypto')
    })
    this.refreshAuthToken = deps.refreshAuthToken
    this.forceRefreshAuthToken = deps.forceRefreshAuthToken
    this.onAuthFailed = deps.onAuthFailed
    this.socketOptions = deps.socketOptions
    this.sessionOpenedAtMs = Date.now()
    console.info('chat_ws.session_open', { chat_id: this.chatId, user_id: this.userId })
  }

  get isOpen(): boolean { return this.socket?.readyState === 1 }
  get isClosed(): boolean { return this._isClosed }
  get inFlight(): boolean { return this._inFlight }
  get confirmedSeq(): number { return this.resumeCursor }

  setAuthToken(token: string | null | undefined): void {
    this.authToken = token ?? null
  }

  private wsProtocols(): string[] | undefined {
    return this.authToken ? ['kyaloon-auth', this.authToken] : undefined
  }

  private async ensureFreshToken(): Promise<void> {
    if (!this.refreshAuthToken) return
    const token = await this.refreshAuthToken()
    this.setAuthToken(token)
  }

  /** Issue a new access token, then close so the one auth retry opens with it. */
  private async refreshForAuthRetry(closeSocket: () => void): Promise<void> {
    try {
      if (this.forceRefreshAuthToken) {
        const token = await this.forceRefreshAuthToken()
        this.setAuthToken(token)
      }
    } catch {
      this.setAuthToken(null)
    }
    closeSocket()
  }

  private openSocket(): WebSocket {
    const url = buildWorkerChatWsUrl(this.apiBase, this.userId, this.chatId)
    const socket = this.createWebSocketFn(url, this.wsProtocols(), this.socketOptions)
    this.socket = socket
    this.resumeCompleteOnSocket = false
    return socket
  }

  private sendResumeFrame(socket: WebSocket): void {
    socket.send(JSON.stringify({ type: 'resume', last_seq: this.resumeCursor }))
  }

  /** Proxy treats any non-string turn_id as the resume sentinel, including null. */
  private isResumeSentinel(raw: Record<string, unknown>): boolean {
    return raw.type === 'turn_end' && typeof raw.turn_id !== 'string'
  }

  private noteConfirmed(raw: Record<string, unknown>): void {
    if (typeof raw.seq !== 'number') return
    if (raw.seq > this.resumeCursor) this.resumeCursor = raw.seq
  }

  private isAuthMismatch(raw: Record<string, unknown>): boolean {
    return raw.type === 'error'
      && raw.code === 'proxy_error'
      && typeof raw.message === 'string'
      && AUTH_MISMATCH_MESSAGES.has(raw.message)
  }

  private logFrame(raw: Record<string, unknown>): void {
    if (typeof __DEV__ === 'undefined' || !__DEV__) return
    const block = raw.block
    const blockType = block && typeof block === 'object' && 'type' in block
      ? (block as { type?: unknown }).type
      : undefined
    console.info('chat_ws.frame', { type: raw.type, seq: raw.seq, turn_id: raw.turn_id, block_type: blockType })
  }

  private clearSentinelWatchdog(): void {
    if (!this.sentinelWatchdogId) return
    clearTimeout(this.sentinelWatchdogId)
    this.sentinelWatchdogId = null
  }

  /** Proxy getUser can drop the first resume. Close so the retry path runs. */
  private armSentinelWatchdog(socket: WebSocket): void {
    this.clearSentinelWatchdog()
    this.sentinelWatchdogId = setTimeout(() => {
      if (!this._inFlight || this.resumeCompleteOnSocket || this.socket !== socket) return
      try { socket.close() } catch { /* onclose retries */ }
    }, this.SENTINEL_WATCHDOG_MS)
  }

  private isProxyFailure(raw: Record<string, unknown>): boolean {
    return raw.type === 'error' && typeof raw.code === 'string' && raw.code.startsWith('proxy_')
  }

  async send(turn: ChatTransportSendRequest, onEvent: (e: ChatStreamEvent) => void): Promise<void> {
    if (this._isClosed) throw new Error('ChatSession is closed')
    if (this._inFlight) throw new Error('ChatSession: send called while a turn is in flight')

    const turnId = this.makeTurnIdFn()
    const turnFrame = buildWorkerTurnFrame({ turnId, messages: turn.messages })

    this._inFlight = true
    this.resumeCursor = Math.max(this.resumeCursor, turn.lastSeq)
    this.currentTurnStreamedSeqs = new Set<number>()
    this.retryAttempt = 0
    this.authMismatchRetryUsed = false
    this.socketOpenScheduled = false
    this.currentTurnStartMs = Date.now()
    this.currentTurnFirstDeltaMs = null

    const outboundEchoTexts = new Map<string, number>()
    if (turnFrame.type === 'user_msg') {
      for (const block of turnFrame.content) {
        if (block.type !== 'text') continue
        outboundEchoTexts.set(block.text, (outboundEchoTexts.get(block.text) ?? 0) + 1)
      }
    }

    return new Promise<void>((resolve, reject) => {
      let currentTurnStarted = false
      let userMsgSent = false
      let echoSeen = false

      const renewTurnTimeout = () => {
        if (this.currentTurnTimeoutId) clearTimeout(this.currentTurnTimeoutId)
        this.currentTurnTimeoutId = setTimeout(() => {
          if (this._inFlight) {
            failTurnPermanently(new Error(`ChatSession turn timed out after ${this.TURN_TIMEOUT_MS}ms`))
          }
        }, this.TURN_TIMEOUT_MS)
      }

      const finishTurn = (resolvedTurnId?: string) => {
        this._inFlight = false
        this.currentRejector = null
        this.retryAttempt = 0
        this.clearSentinelWatchdog()
        if (this.currentTurnTimeoutId) {
          clearTimeout(this.currentTurnTimeoutId)
          this.currentTurnTimeoutId = null
        }
        console.info('chat_ws.turn_complete', {
          chat_id: this.chatId,
          turn_id: resolvedTurnId,
          duration_ms: this.currentTurnStartMs !== null ? Date.now() - this.currentTurnStartMs : undefined,
          time_to_first_delta_ms: this.currentTurnFirstDeltaMs,
        })
        this.turnsServed++
        this.currentTurnStartMs = null
        this.currentTurnFirstDeltaMs = null
        resolve()
      }

      const failTurnPermanently = (err: Error) => {
        this._inFlight = false
        this.currentRejector = null
        this.clearSentinelWatchdog()
        if (this.currentTurnTimeoutId) {
          clearTimeout(this.currentTurnTimeoutId)
          this.currentTurnTimeoutId = null
        }
        if (this.retryAttempt > 0) {
          console.info('chat_ws.reconnect_exhausted', { chat_id: this.chatId, attempts: this.retryAttempt })
        }
        this._isClosed = true
        try { this.socket?.close() } catch { /* already closed */ }
        this.socket = null
        reject(err)
      }

      const refillEchoes = () => {
        outboundEchoTexts.clear()
        if (turnFrame.type !== 'user_msg') return
        for (const block of turnFrame.content) {
          if (block.type !== 'text') continue
          outboundEchoTexts.set(block.text, (outboundEchoTexts.get(block.text) ?? 0) + 1)
        }
      }

      const sendUserMsg = (resend = false) => {
        if (resend) {
          refillEchoes()
          echoSeen = false
        }
        userMsgSent = true
        this.socket!.send(JSON.stringify(turnFrame))
      }

      const maybeSendUserMsg = () => {
        if (!userMsgSent) {
          sendUserMsg(false)
          renewTurnTimeout()
          return
        }
        if (!echoSeen && !currentTurnStarted) {
          sendUserMsg(true)
          renewTurnTimeout()
        }
      }

      const wireSocket = (socket: WebSocket, isReconnect: boolean) => {
        socket.onopen = () => {
          if (isReconnect || !this.resumeCompleteOnSocket) {
            this.sendResumeFrame(socket)
            this.resumeCompleteOnSocket = false
            this.armSentinelWatchdog(socket)
            renewTurnTimeout()
            if (isReconnect) {
              console.info('chat_ws.reconnect_success', {
                chat_id: this.chatId,
                attempt: this.retryAttempt,
                duration_ms: this.currentReconnectStartMs !== null ? Date.now() - this.currentReconnectStartMs : undefined,
              })
              this.currentReconnectStartMs = null
            }
          }
        }

        socket.onmessage = (event: MessageEvent) => {
          let frame: unknown
          try { frame = JSON.parse(String(event.data)) } catch { return }

          const raw = frame as Record<string, unknown>
          this.logFrame(raw)
          if (raw.type === 'delta' || raw.type === 'block_end' || raw.type === 'tool_use'
              || raw.type === 'tool_use_start'
              || raw.type === 'tool_progress' || raw.type === 'chat_meta'
              || raw.type === 'agent_activity'
              || raw.type === 'turn_begin') {
            renewTurnTimeout()
          }
          if (raw.type === 'delta' && typeof raw.seq === 'number') {
            this.currentTurnStreamedSeqs.add(raw.seq)
            if (this.currentTurnFirstDeltaMs === null && this.currentTurnStartMs !== null) {
              this.currentTurnFirstDeltaMs = Date.now() - this.currentTurnStartMs
            }
          }
          if (raw.type === 'block_end' || raw.type === 'tool_use') this.noteConfirmed(raw)
          if (raw.type === 'turn_begin' && raw.turn_id === turnId) currentTurnStarted = true

          if (this.isAuthMismatch(raw)) {
            if (!this.authMismatchRetryUsed) {
              this.authMismatchRetryUsed = true
              void this.refreshForAuthRetry(() => {
                try { socket.close() } catch { /* onclose retries once */ }
              })
              return
            }
            this.onAuthFailed?.()
            failTurnPermanently(new Error('authentication required'))
            return
          }

          if (!userMsgSent && this.isProxyFailure(raw)) {
            try { socket.close() } catch { /* onclose retries */ }
            return
          }

          const applyChatMeta = () => {
            if (raw.type === 'chat_meta' && typeof raw.chat_id === 'string' && raw.chat_id !== this.chatId) {
              const oldId = this.chatId
              this.chatId = raw.chat_id
              this.onChatIdChange?.(oldId, raw.chat_id)
            }
          }

          const acceptSentinel = () => {
            this.resumeCompleteOnSocket = true
            this.clearSentinelWatchdog()
            maybeSendUserMsg()
          }

          if (!this.resumeCompleteOnSocket && !isReconnect) {
            applyChatMeta()
            if (raw.type === 'error') {
              const converted = workerFrameToEvent(frame)
              if (converted) onEvent(converted)
              if (converted?.type === 'error') finishTurn()
              return
            }
            if (raw.type === 'turn_end' && this.isResumeSentinel(raw)) {
              acceptSentinel()
              return
            }
            return
          }

          if (!this.resumeCompleteOnSocket && isReconnect) {
            const seq = typeof raw.seq === 'number' ? raw.seq : undefined
            if (!this.isResumeSentinel(raw) && seq !== undefined && seq <= turn.lastSeq) return
            if (isOutboundTextEcho(raw, outboundEchoTexts)) {
              echoSeen = true
              return
            }
          } else if (this.resumeCompleteOnSocket && !currentTurnStarted
              && isOutboundTextEcho(raw, outboundEchoTexts)) {
            echoSeen = true
            return
          }

          if (raw.type === 'turn_end') {
            const seq = typeof raw.seq === 'number' ? raw.seq : turn.lastSeq
            if (!this.resumeCompleteOnSocket && this.isResumeSentinel(raw)) {
              acceptSentinel()
              return
            }
            if (raw.turn_id === turnId) {
              this.noteConfirmed(raw)
              onEvent({ type: 'done', version: seq })
              finishTurn(turnId)
            }
            return
          }

          applyChatMeta()

          const converted = workerFrameToEvent(frame)
          if (!converted) return
          if ((converted.type === 'text' || converted.type === 'reasoning') && typeof raw.seq === 'number') {
            onEvent({ ...converted, seq: raw.seq })
          } else {
            onEvent(converted)
          }
          if (converted.type === 'error') finishTurn()
        }

        socket.onerror = () => {
          // onclose drives retry.
        }

        socket.onclose = () => {
          this.clearSentinelWatchdog()
          if (!this._inFlight) {
            this._isClosed = true
            this.socket = null
            return
          }
          const authRetry = this.authMismatchRetryUsed && socket === this.socket
          if (authRetry && !this.socketOpenScheduled) {
            this.socketOpenScheduled = true
            beginSocket(userMsgSent)
            return
          }
          if (this.retryAttempt >= this.retryDelaysMs.length) {
            failTurnPermanently(new Error(
              `ChatSession reconnect exhausted after ${this.retryDelaysMs.length} attempts`,
            ))
            return
          }
          const delay = this.retryDelaysMs[this.retryAttempt++]
          this.currentReconnectStartMs = Date.now()
          setTimeout(() => {
            if (!this._inFlight) return
            console.info('chat_ws.reconnect_attempt', {
              chat_id: this.chatId,
              attempt: this.retryAttempt,
              reason: 'transport_close',
            })
            beginSocket(true)
          }, delay)
        }
      }

      const beginSocket = (isReconnect: boolean) => {
        const attach = () => {
          if (this._isClosed || !this._inFlight) return
          wireSocket(this.openSocket(), isReconnect)
        }
        if (!this.refreshAuthToken) {
          attach()
          return
        }
        void this.ensureFreshToken().then(() => {
          attach()
        }).catch(err => {
          failTurnPermanently(err instanceof Error ? err : new Error('ChatSession token refresh failed'))
        })
      }

      this.currentRejector = reject

      if (turn.emitChatMeta) {
        onEvent({ type: 'chat_meta', chat_id: this.chatId, version: turn.lastSeq, title: null })
      }

      if (this.socket && this.socket.readyState === 1 && this.resumeCompleteOnSocket) {
        wireSocket(this.socket, false)
        sendUserMsg()
        renewTurnTimeout()
      } else if (this.socket && this.socket.readyState === 1) {
        wireSocket(this.socket, false)
        renewTurnTimeout()
        this.armSentinelWatchdog(this.socket)
      } else if (this.socket && this.socket.readyState === 0) {
        wireSocket(this.socket, false)
      } else {
        beginSocket(false)
      }
    })
  }

  private socketOpenScheduled = false

  preconnect(lastSeq = 0): void {
    if (lastSeq > this.resumeCursor) this.resumeCursor = lastSeq
    if (this._isClosed || this._inFlight) return
    if (this.socket && (this.socket.readyState === 0 || this.socket.readyState === 1)) return

    const start = () => {
      if (this._isClosed || this._inFlight) return
      if (this.socket && (this.socket.readyState === 0 || this.socket.readyState === 1)) return
      const socket = this.openSocket()

      socket.onopen = () => {
        if (this.socket !== socket || this._inFlight) return
        this.sendResumeFrame(socket)
      }

      socket.onmessage = (event: MessageEvent) => {
        if (this._inFlight) return
        let frame: unknown
        try { frame = JSON.parse(String(event.data)) } catch { return }
        const raw = frame as Record<string, unknown>
        this.logFrame(raw)
        if ((raw.type === 'block_end' || raw.type === 'tool_use') && typeof raw.seq === 'number') {
          this.noteConfirmed(raw)
        }
        if (raw.type === 'chat_meta' && typeof raw.chat_id === 'string' && raw.chat_id !== this.chatId) {
          const oldId = this.chatId
          this.chatId = raw.chat_id
          this.onChatIdChange?.(oldId, raw.chat_id)
        }
        if (this.isAuthMismatch(raw)) {
          if (!this.authMismatchRetryUsed) {
            this.authMismatchRetryUsed = true
            this.preconnectAuthRetry = true
            void this.refreshForAuthRetry(() => {
              try { socket.close() } catch { /* onclose reopens once */ }
            })
            return
          }
          this.preconnectAuthRetry = false
          this.onAuthFailed?.()
          try { socket.close() } catch { /* stay closed */ }
          return
        }
        if (this.isResumeSentinel(raw)) this.resumeCompleteOnSocket = true
      }

      socket.onerror = () => { /* onclose resets idle state */ }

      socket.onclose = () => {
        if (this._inFlight) return
        const retryAuth = this.preconnectAuthRetry
        this.preconnectAuthRetry = false
        if (this.socket === socket) {
          this.socket = null
          this.resumeCompleteOnSocket = false
        }
        if (retryAuth) this.preconnect()
      }
    }

    if (!this.refreshAuthToken) {
      start()
      return
    }
    void this.ensureFreshToken().then(() => {
      start()
    }).catch(() => { /* send() is the backstop */ })
  }

  abort(): void {
    if (!this._inFlight) return
    this._inFlight = false
    this.clearSentinelWatchdog()
    if (this.currentTurnTimeoutId) {
      clearTimeout(this.currentTurnTimeoutId)
      this.currentTurnTimeoutId = null
    }
    if (this.currentRejector) {
      this.currentRejector(new Error('ChatSession turn aborted'))
      this.currentRejector = null
    }
  }

  close(): void {
    console.info('chat_ws.session_close', {
      chat_id: this.chatId,
      reason: 'explicit',
      turns_served: this.turnsServed,
      age_ms: Date.now() - this.sessionOpenedAtMs,
    })
    this._isClosed = true
    this._inFlight = false
    this.clearSentinelWatchdog()
    if (this.currentTurnTimeoutId) {
      clearTimeout(this.currentTurnTimeoutId)
      this.currentTurnTimeoutId = null
    }
    if (this.currentRejector) {
      this.currentRejector(new Error('ChatSession closed during turn'))
      this.currentRejector = null
    }
    if (this.socket && this.socket.readyState !== 3) {
      try { this.socket.close() } catch { /* already closed */ }
    }
    this.socket = null
  }
}
