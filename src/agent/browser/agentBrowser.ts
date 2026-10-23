import { z } from 'zod/v4'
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
import { CHORE_FACTS, type ChoreFacts } from '../runtime/chore-facts'

export interface AgentBrowserNative {
  configureTask(json: string): Promise<string>
  loadUrl(json: string): Promise<string>
  observe(json: string): Promise<string>
  step(json: string): Promise<string>
  cancel(json: string): Promise<string>
  clearTask(json: string): Promise<string>
  getMode(): Promise<string>
}

export interface ModeChangeEvent {
  readonly mode: string
  readonly gen: number
}

export const EXTERNAL_APP_OUTCOMES = ['blocked', 'opening', 'opened', 'no_app'] as const
export type ExternalAppOutcome = (typeof EXTERNAL_APP_OUTCOMES)[number]

export interface ExternalAppEvent {
  readonly scheme: string
  readonly mode: NativeMode
  readonly outcome: ExternalAppOutcome
}

export const NAV_BLOCK_REASONS = ['external_scheme', 'host_outside_scope', 'checkout_route', 'target_unknown', 'tab_limit'] as const
export type NavBlockReason = (typeof NAV_BLOCK_REASONS)[number]

export interface NavBlockedEvent {
  readonly reason: NavBlockReason
}

export interface AgentBrowserModeNative {
  takeOver(): Promise<string>
  resume(json?: string): Promise<string>
  getMode(): Promise<string>
  readChore(): Promise<string>
  addListener(event: 'onModeChange', listener: (event: ModeChangeEvent) => void): { remove(): void }
}

export interface ModeStamp {
  readonly mode: NativeMode
  readonly gen: number
}

export type ModeReply = ({ readonly kind: 'mode' } & ModeStamp) | { readonly kind: 'no_view' } | { readonly kind: 'failed' }

export interface ChoreFactsRead {
  readonly kind: 'read'
  readonly facts: ChoreFacts
  readonly idleMs: number
  readonly active: boolean
  readonly keyboard: boolean
  readonly loading: boolean
}

export type ChoreRead = ChoreFactsRead | { readonly kind: 'no_view' } | { readonly kind: 'failed' }

export const NATIVE_ERROR_CODES = ['invalid_call', 'no_running_task', 'busy', 'no_view', 'no_runtime'] as const
export type NativeErrorCode = (typeof NATIVE_ERROR_CODES)[number]
export type AgentBrowserErrorCode = NativeErrorCode | 'invalid_request' | 'invalid_reply' | 'native_unresponsive'

export const BACKSTOP_EXTRA_MS = 70_000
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
  let occupied: Promise<void> | null = null
  const exclusive = (send: (json: string) => Promise<string>) => (json: string): Promise<string> => {
    const reply = occupied === null ? send(json) : occupied.then(() => send(json))
    const free = (): void => {
      if (occupied === settled) occupied = null
    }
    const settled = reply.then(free, free)
    occupied = settled
    return reply
  }
  return {
    configureTask: (request) => call(exclusive((json) => native.configureTask(json)), 'NativeTaskContext', request, 'ConfigureTaskReply', quick),
    loadUrl: (request) => call(exclusive((json) => native.loadUrl(json)), 'LoadUrlRequest', request, 'LoadUrlReply', request.deadline_ms + BACKSTOP_EXTRA_MS),
    observe: (request) => call(exclusive((json) => native.observe(json)), 'ObserveRequest', request, 'PageSnapshot', request.deadline_ms + BACKSTOP_EXTRA_MS),
    step: (request) => call(exclusive((json) => native.step(json)), 'StepRequest', request, 'StepReply', request.deadline_ms + BACKSTOP_EXTRA_MS),
    cancel: (request) => call((json) => native.cancel(json), 'CancelRequest', request, 'CancelReply', quick),
    clearTask: (request) => call(exclusive((json) => native.clearTask(json)), 'ClearTaskRequest', request, 'ClearTaskReply', quick),
    getMode: async () => unwrapModeStamp(await withBackstop(native.getMode(), quick)).mode,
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

export function readModeStamp(value: unknown): ModeStamp | null {
  if (typeof value !== 'object' || value === null || !('mode' in value) || !('gen' in value)) return null
  const mode = parseContract('NativeMode', value.mode)
  const gen = value.gen
  if (!mode.ok || typeof gen !== 'number' || !Number.isSafeInteger(gen) || gen < 0) return null
  return { mode: mode.value, gen }
}

export function unwrapModeStamp(text: string): ModeStamp {
  const stamp = readModeStamp(readEnvelope(text))
  if (stamp === null) throw new AgentBrowserError('invalid_reply')
  return stamp
}

export function readModeReply(text: string): ModeReply {
  try {
    return { kind: 'mode', ...unwrapModeStamp(text) }
  } catch (error: unknown) {
    if (error instanceof AgentBrowserError && error.code === 'no_view') return { kind: 'no_view' }
    return { kind: 'failed' }
  }
}

export function modeReplyOf(reply: Promise<string>, backstopMs: number = QUICK_CALL_BACKSTOP_MS): Promise<ModeReply> {
  return withBackstop(reply, backstopMs).then(readModeReply, (): ModeReply => ({ kind: 'failed' }))
}

const ChoreReadValue = z.strictObject({
  facts: z.record(z.enum(CHORE_FACTS), z.boolean()),
  idle_ms: z.number().int().nonnegative(),
  active: z.boolean(),
  keyboard: z.boolean(),
  loading: z.boolean(),
})

export function readChoreReply(text: string): ChoreRead {
  let value: unknown
  try {
    value = readEnvelope(text)
  } catch (error: unknown) {
    return error instanceof AgentBrowserError && error.code === 'no_view' ? { kind: 'no_view' } : { kind: 'failed' }
  }
  const parsed = ChoreReadValue.safeParse(value)
  if (!parsed.success) return { kind: 'failed' }
  const { facts, idle_ms: idleMs, active, keyboard, loading } = parsed.data
  return { kind: 'read', facts, idleMs, active, keyboard, loading }
}

export function choreReadOf(call: Promise<string>, backstopMs: number = QUICK_CALL_BACKSTOP_MS): Promise<ChoreRead> {
  return withBackstop(call, backstopMs).then(readChoreReply, (): ChoreRead => ({ kind: 'failed' }))
}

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
