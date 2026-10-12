// Node 12: the typed client of the agent-browser Expo module.
// The native module takes one JSON string and returns one JSON envelope (spec section 3).
// This client checks each request and each reply with the node 06 schemas.
import { parseContract } from '../agent-contracts'
import type {
  CancelReply,
  CancelRequest,
  ClearTaskReply,
  ClearTaskRequest,
  ConfigureTaskReply,
  ContractType,
  LoadUrlReply,
  LoadUrlRequest,
  NativeMode,
  NativeTaskContext,
  ObserveRequest,
  PageSnapshot,
  SchemaName,
  StepReply,
  StepRequest,
} from '../agent-contracts'

/** The JSON-string methods of `modules/agent-browser`. */
export interface AgentBrowserNative {
  configureTask(json: string): Promise<string>
  loadUrl(json: string): Promise<string>
  observe(json: string): Promise<string>
  step(json: string): Promise<string>
  cancel(json: string): Promise<string>
  clearTask(json: string): Promise<string>
  getMode(): Promise<string>
}

/** The codes that the native bridge sends in an error envelope. */
export const NATIVE_ERROR_CODES = ['invalid_call', 'no_running_task', 'busy', 'no_view'] as const
export type NativeErrorCode = (typeof NATIVE_ERROR_CODES)[number]
export type AgentBrowserErrorCode = NativeErrorCode | 'invalid_request' | 'invalid_reply' | 'native_unresponsive'

/**
 * Owner decision, 2026-10-05: Swift is the only clock for a step. The client waits for the
 * Swift reply and gives up only when Swift does not answer by `deadline_ms + BACKSTOP_EXTRA_MS`.
 * The 70 s cover the bot-check wait of up to 60 s (spec section 7) plus 10 s of margin.
 */
export const BACKSTOP_EXTRA_MS = 70_000
/** The backstop of a call that carries no deadline: configureTask, cancel, clearTask, getMode. */
export const QUICK_CALL_BACKSTOP_MS = 15_000

export class AgentBrowserError extends Error {
  readonly code: AgentBrowserErrorCode

  constructor(code: AgentBrowserErrorCode) {
    super(`agent browser: ${code}`)
    this.name = 'AgentBrowserError'
    this.code = code
  }
}

export interface AgentBrowser {
  configureTask(request: NativeTaskContext): Promise<ConfigureTaskReply>
  loadUrl(request: LoadUrlRequest): Promise<LoadUrlReply>
  observe(request: ObserveRequest): Promise<PageSnapshot>
  step(request: StepRequest): Promise<StepReply>
  cancel(request: CancelRequest): Promise<CancelReply>
  clearTask(request: ClearTaskRequest): Promise<ClearTaskReply>
  getMode(): Promise<NativeMode>
}

export function createAgentBrowser(native: AgentBrowserNative): AgentBrowser {
  const quick = QUICK_CALL_BACKSTOP_MS
  return {
    configureTask: (request) => call((json) => native.configureTask(json), 'NativeTaskContext', request, 'ConfigureTaskReply', quick),
    loadUrl: (request) => call((json) => native.loadUrl(json), 'LoadUrlRequest', request, 'LoadUrlReply', request.deadline_ms + BACKSTOP_EXTRA_MS),
    observe: (request) => call((json) => native.observe(json), 'ObserveRequest', request, 'PageSnapshot', request.deadline_ms + BACKSTOP_EXTRA_MS),
    step: (request) => call((json) => native.step(json), 'StepRequest', request, 'StepReply', request.deadline_ms + BACKSTOP_EXTRA_MS),
    cancel: (request) => call((json) => native.cancel(json), 'CancelRequest', request, 'CancelReply', quick),
    clearTask: (request) => call((json) => native.clearTask(json), 'ClearTaskRequest', request, 'ClearTaskReply', quick),
    getMode: async () => unwrap('NativeMode', await withBackstop(native.getMode(), quick)),
  }
}

async function call<R extends SchemaName>(
  send: (json: string) => Promise<string>,
  requestSchema: SchemaName,
  request: unknown,
  replySchema: R,
  backstopMs: number,
): Promise<ContractType<R>> {
  if (!parseContract(requestSchema, request).ok) throw new AgentBrowserError('invalid_request')
  return unwrap(replySchema, await withBackstop(send(JSON.stringify(request)), backstopMs))
}

/** Waits for the native reply. Only a missing reply at the backstop ends the wait. A late reply is ignored. */
function withBackstop<T>(reply: Promise<T>, backstopMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AgentBrowserError('native_unresponsive')), backstopMs)
    reply.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/** Reads one native envelope. Anything that is not a valid envelope is `invalid_reply`. */
export function unwrap<R extends SchemaName>(schema: R, text: string): ContractType<R> {
  const parsed = parseContract(schema, readEnvelope(text))
  if (!parsed.ok) throw new AgentBrowserError('invalid_reply')
  return parsed.value
}

export function readEnvelope(text: string): unknown {
  let envelope: unknown
  try {
    envelope = JSON.parse(text)
  } catch {
    throw new AgentBrowserError('invalid_reply')
  }
  if (typeof envelope !== 'object' || envelope === null || !('ok' in envelope)) throw new AgentBrowserError('invalid_reply')
  if (envelope.ok === false) {
    const error = 'error' in envelope ? envelope.error : undefined
    const code = NATIVE_ERROR_CODES.find((known) => known === error)
    throw new AgentBrowserError(code ?? 'invalid_reply')
  }
  if (envelope.ok !== true || !('value' in envelope)) throw new AgentBrowserError('invalid_reply')
  return envelope.value
}
