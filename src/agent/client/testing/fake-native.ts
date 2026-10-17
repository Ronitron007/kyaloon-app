import {
  BROWSER_ACTION_CONTRACTS,
  canonicalJson,
  parseContract,
  type ActionResult,
  type ActionType,
  type ContractType,
  type LoadUrlReply,
  type NativeAction,
  type NativeMode,
  type SchemaName,
  type StepReply,
  type StepRequest,
} from '../../agent-contracts'
import type { AgentBrowserModeNative, AgentBrowserNative, ModeChangeEvent, ModeStamp, NativeErrorCode } from '../../browser/agentBrowser'
import type { NativeOp, SharedLog } from './log'

export type FakeFailure = NativeErrorCode | 'invalid_reply' | 'native_unresponsive'

export type ModeFailure = 'no_view' | 'unresponsive'

export type EchoOrder = 'before_reply' | 'after_reply'

export interface FakeNative {
  forProcess(process: number): AgentBrowserNative
  kill(process: number): void
  release(id?: string): void
  touch(afterAction: number): void
  failNext(code: FakeFailure): void
  answerWith(golden: string): void
  steps(toolUseId: string): number
  loads(requestId: string): number
  held(): number
  modeFor(process: number): AgentBrowserModeNative
  touchPage(process: number): void
  failModeNext(code: ModeFailure): void
  mode(process: number): NativeMode
  stamp(process: number): ModeStamp
  echoOrder(order: EchoOrder): void
  touchAfterReply(): void
}

const GOLDEN_DIR = '../../../../modules/agent-browser/golden/'
const golden = import.meta.glob<string>('../../../../modules/agent-browser/golden/*.json', { eager: true, import: 'default', query: '?raw' })

function goldenValue<N extends SchemaName>(schema: N, file: string): ContractType<N> {
  const text = golden[`${GOLDEN_DIR}${file}`]
  if (text === undefined) throw new Error(`modules/agent-browser/golden has no ${file}`)
  const parsed = parseContract(schema, JSON.parse(text))
  if (!parsed.ok) throw new Error(`${file} fails ${schema}`)
  return parsed.value
}

interface GoldenStep {
  readonly name: string
  readonly request: StepRequest
  readonly reply: StepReply
}

const STEPS: readonly GoldenStep[] = Object.keys(golden)
  .map((path) => path.slice(GOLDEN_DIR.length))
  .filter((file) => file.startsWith('StepReply.'))
  .sort()
  .map((file) => {
    const name = file.slice('StepReply.'.length, -'.json'.length)
    return { name, request: goldenValue('StepRequest', `StepRequest.${name}.json`), reply: goldenValue('StepReply', file) }
  })

const DEFAULT_STEPS = STEPS.filter((step) => step.reply.page.withheld === undefined && step.reply.results.every((result) => result.status === 'ok'))
const BASE_REPLY = goldenValue('StepReply', 'StepReply.navigate-ok.json')
const WITHHELD_PAGE = goldenValue('StepReply', 'StepReply.takeover.json').page
const LOADED = goldenValue('LoadUrlReply', 'LoadUrlReply.ok.json')
const OBSERVED = goldenValue('PageSnapshot', 'PageSnapshot.basic.json')
const REFUSED_LOAD: LoadUrlReply = { ok: false, error: 'user_control', page: WITHHELD_PAGE }
const CONFIGURED = goldenValue('ConfigureTaskReply', 'ConfigureTaskReply.ok.json')
const CLEARED = goldenValue('ClearTaskReply', 'ClearTaskReply.ok.json')
const CANCEL_REPLY = goldenValue('CancelReply', 'CancelReply.not-running.json')
const QUIET_PAGE = {
  facts: { login_wall: false, otp_prompt: false, challenge: false, location_prompt: false, login_stage: false, payment_stage: false },
  idle_ms: 0,
  active: true,
  keyboard: false,
  loading: false,
}
const READ_KINDS: ReadonlySet<ActionType> = new Set(BROWSER_ACTION_CONTRACTS.filter((contract) => contract.read_kind !== null).map((contract) => contract.type))

function envelope(value: unknown): string {
  return JSON.stringify({ ok: true, value })
}

function canonical(value: unknown): string {
  const json = parseContract('JsonValue', JSON.parse(JSON.stringify(value)))
  if (!json.ok) throw new Error('the value is not JSON')
  return canonicalJson(json.value)
}

function sameActions(a: StepRequest, b: StepRequest): boolean {
  return canonical(a.actions) === canonical(b.actions)
}

function sameTypes(a: StepRequest, b: StepRequest): boolean {
  return a.actions.length === b.actions.length && a.actions.every((action, i) => action.type === b.actions[i]?.type)
}

function echoOf(action: NativeAction): { ref?: number; target_id?: string } {
  return {
    ...('ref' in action && action.ref !== undefined ? { ref: action.ref } : {}),
    ...(action.type === 'navigate' && 'target_id' in action && action.target_id !== undefined ? { target_id: action.target_id } : {}),
  }
}

function echoed(results: readonly ActionResult[], actions: readonly NativeAction[]): ActionResult[] {
  return results.map((result, i) => {
    const { ref: _ref, target_id: _target, ...rest } = result
    const action = actions[i]
    return action === undefined ? rest : { ...rest, ...echoOf(action) }
  })
}

function builtReply(actions: readonly NativeAction[]): StepReply {
  const stop = actions.findIndex((action) => READ_KINDS.has(action.type))
  const results = actions.map((action, index): ActionResult => {
    const echo = echoOf(action)
    if (stop === -1 || index < stop) return { index, type: action.type, status: 'ok', ms: 0, ...echo }
    if (index === stop) return { index, type: action.type, status: 'not_run', reason: 'not_sent', detail: 'phase_unavailable', ms: 0, ...echo }
    return { index, type: action.type, status: 'not_run', reason: 'after_failure', ...echo }
  })
  return { ...BASE_REPLY, results }
}

function takeoverReply(actions: readonly NativeAction[], afterAction: number): StepReply {
  const results = actions.map((action, index): ActionResult => {
    const echo = echoOf(action)
    return index < afterAction
      ? { index, type: action.type, status: 'ok', ms: 0, ...echo }
      : { index, type: action.type, status: 'refused_user_control', reason: 'user_control', ...echo }
  })
  return { results, page: WITHHELD_PAGE, timings: BASE_REPLY.timings }
}

function field(json: string, key: string): string | null {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null || !(key in value)) return null
  const found: unknown = Reflect.get(value, key)
  return typeof found === 'string' ? found : null
}

function idOf(op: NativeOp, json: string): string | null {
  if (op === 'step') return field(json, 'tool_use_id')
  if (op === 'loadUrl') return field(json, 'request_id')
  return field(json, 'task_id')
}

interface PendingEvent {
  readonly handle: ReturnType<typeof setImmediate>
  readonly fire: () => void
}

interface Held {
  readonly process: number
  readonly op: 'step' | 'loadUrl' | 'observe'
  readonly id: string | null
  readonly json: string
  readonly resolve: (text: string) => void
  readonly reject: (error: Error) => void
}

export function createFakeNative(log: SharedLog): FakeNative {
  const dead = new Set<number>()
  const stepCounts = new Map<string, number>()
  const loadCounts = new Map<string, number>()
  let held: Held[] = []
  let failing: FakeFailure | null = null
  let touchAt: number | null = null
  let scripted: GoldenStep | null = null
  const stamps = new Map<number, ModeStamp>()
  const listeners = new Map<number, Set<(event: ModeChangeEvent) => void>>()
  let modeFailing: ModeFailure | null = null
  let echo: EchoOrder = 'before_reply'
  let pending: PendingEvent[] = []
  let touchArmed = false

  const stampOf = (process: number): ModeStamp => stamps.get(process) ?? { mode: 'agent', gen: 0 }
  const modeOf = (process: number): NativeMode => stampOf(process).mode

  const emit = (process: number, stamp: ModeStamp) => {
    for (const listener of [...(listeners.get(process) ?? [])]) listener({ mode: stamp.mode, gen: stamp.gen })
  }

  const later = (fire: () => void) => {
    const event: PendingEvent = {
      handle: setImmediate(() => {
        pending = pending.filter((other) => other !== event)
        fire()
      }),
      fire,
    }
    pending.push(event)
  }

  const flushPending = () => {
    const due = pending
    pending = []
    for (const event of due) {
      clearImmediate(event.handle)
      event.fire()
    }
  }

  const setMode = (process: number, mode: NativeMode, order: EchoOrder) => {
    if (modeOf(process) === mode) return
    const stamp: ModeStamp = { mode, gen: stampOf(process).gen + 1 }
    stamps.set(process, stamp)
    if (order === 'before_reply') return emit(process, stamp)
    later(() => emit(process, stamp))
  }

  const touchPage = (process: number) => {
    if (modeOf(process) === 'agent') setMode(process, 'user', 'before_reply')
  }

  const modeCall = (process: number, op: NativeOp | null, mode: NativeMode | null): Promise<string> => {
    flushPending()
    if (dead.has(process)) return Promise.reject(new Error('killed'))
    if (op !== null) log.push({ kind: 'native', process, op, id: null })
    const code = modeFailing
    modeFailing = null
    if (code === 'unresponsive') return new Promise<string>(() => {})
    if (code === 'no_view') return Promise.resolve(JSON.stringify({ ok: false, error: 'no_view' }))
    if (mode !== null) setMode(process, mode, echo)
    if (mode !== null && touchArmed) {
      touchArmed = false
      later(() => touchPage(process))
    }
    return Promise.resolve(envelope(stampOf(process)))
  }

  const bump = (counts: Map<string, number>, id: string | null) => {
    if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1)
  }

  const stepReply = (request: StepRequest): StepReply | Error => {
    if (touchAt !== null) {
      const at = touchAt
      touchAt = null
      return takeoverReply(request.actions, at)
    }
    if (scripted !== null) {
      const step = scripted
      scripted = null
      return sameActions(step.request, request) ? step.reply : new Error(`StepRequest.${step.name}.json does not match the step`)
    }
    const match = DEFAULT_STEPS.find((step) => sameActions(step.request, request)) ?? DEFAULT_STEPS.find((step) => sameTypes(step.request, request))
    return match === undefined ? builtReply(request.actions) : { ...match.reply, results: echoed(match.reply.results, request.actions) }
  }

  const answer = (call: Held) => {
    const user = modeOf(call.process) === 'user'
    if (call.op === 'loadUrl') return call.resolve(envelope(user ? REFUSED_LOAD : LOADED))
    if (call.op === 'observe') return call.resolve(envelope(user ? WITHHELD_PAGE : OBSERVED))
    const request = parseContract('StepRequest', JSON.parse(call.json))
    if (!request.ok) return call.reject(new Error('the fake native got a step request that fails its schema'))
    const reply = user ? takeoverReply(request.value.actions, 0) : stepReply(request.value)
    return reply instanceof Error ? call.reject(reply) : call.resolve(envelope(reply))
  }

  const failure = (): Promise<string> | null => {
    const code = failing
    failing = null
    if (code === null) return null
    if (code === 'native_unresponsive') return new Promise<string>(() => {})
    if (code === 'invalid_reply') return Promise.resolve(envelope({ invalid: true }))
    return Promise.resolve(JSON.stringify({ ok: false, error: code }))
  }

  const quick = (process: number, op: NativeOp | null, json: string, value: unknown): Promise<string> => {
    if (dead.has(process)) return Promise.reject(new Error('killed'))
    if (op !== null) log.push({ kind: 'native', process, op, id: idOf(op, json) })
    return failure() ?? Promise.resolve(envelope(value))
  }

  const hold = (process: number, op: Held['op'], json: string): Promise<string> => {
    if (dead.has(process)) return Promise.reject(new Error('killed'))
    const id = idOf(op, json)
    log.push({ kind: 'native', process, op, id })
    if (op === 'step') bump(stepCounts, id)
    if (op === 'loadUrl') bump(loadCounts, id)
    return failure() ?? new Promise<string>((resolve, reject) => {
      held.push({ process, op, id, json, resolve, reject })
    })
  }

  return {
    forProcess: (process) => ({
      configureTask: (json) => quick(process, 'configureTask', json, CONFIGURED),
      loadUrl: (json) => hold(process, 'loadUrl', json),
      observe: (json) => hold(process, 'observe', json),
      step: (json) => hold(process, 'step', json),
      cancel: (json) => quick(process, null, json, CANCEL_REPLY),
      clearTask: (json) => quick(process, 'clearTask', json, CLEARED),
      getMode: () => quick(process, null, '', stampOf(process)),
    }),
    modeFor: (process) => ({
      takeOver: () => modeCall(process, 'takeOver', 'user'),
      resume: () => modeCall(process, 'resume', 'agent'),
      getMode: () => modeCall(process, null, null),
      readChore: () => (dead.has(process) ? Promise.reject(new Error('killed')) : Promise.resolve(envelope(QUIET_PAGE))),
      addListener: (_event, listener) => {
        const set = listeners.get(process) ?? new Set()
        set.add(listener)
        listeners.set(process, set)
        return {
          remove: () => {
            set.delete(listener)
          },
        }
      },
    }),
    touchPage,
    failModeNext: (code) => {
      modeFailing = code
    },
    mode: modeOf,
    stamp: stampOf,
    echoOrder: (order) => {
      echo = order
    },
    touchAfterReply: () => {
      touchArmed = true
    },
    kill: (process) => {
      dead.add(process)
      listeners.delete(process)
      held = held.filter((call) => call.process !== process)
    },
    release: (id) => {
      const ready = held.filter((call) => id === undefined || call.id === id)
      held = held.filter((call) => !ready.includes(call))
      for (const call of ready) answer(call)
    },
    touch: (afterAction) => {
      touchAt = afterAction
    },
    failNext: (code) => {
      failing = code
    },
    answerWith: (name) => {
      const step = STEPS.find((candidate) => candidate.name === name)
      if (step === undefined) throw new Error(`modules/agent-browser/golden has no StepReply.${name}.json`)
      scripted = step
    },
    steps: (toolUseId) => stepCounts.get(toolUseId) ?? 0,
    loads: (requestId) => loadCounts.get(requestId) ?? 0,
    held: () => held.length + pending.length,
  }
}
