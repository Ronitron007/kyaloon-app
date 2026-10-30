import { z } from 'zod/v4'
import { CONTRACT_MAJOR, CONTRACT_NAME, NativeAction, OBSERVATION_MAX_UNITS, parseContract } from '../agent-contracts'
import type { ActionType, NativeTaskContext, ObserveRequest, PageSnapshot, StepRequest } from '../agent-contracts'
import { CHORE_FACTS } from '../runtime/chore-facts'
import { AgentBrowserError, readEnvelope, type AgentBrowserNative, type ChoreRead, type ExternalAppEvent, type NavBlockedEvent } from './agentBrowser'

export const LAB_CONTRACT_HASH = `sha256:${'0'.repeat(64)}`

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export const LAB_BLOCKED_TEXT = 'Sign out first. The lab does not run while a production agent exists.'

export function labViewStore(productionAgent: object | null, dataStoreId: string | null): string | null {
  return productionAgent === null ? dataStoreId : null
}

export function labTaskId(random: () => number): string {
  const pick = (alphabet: string) => alphabet[Math.floor(random() * alphabet.length) % alphabet.length]
  let id = `task_${pick('01234567')}`
  for (let i = 0; i < 25; i += 1) id += pick(CROCKFORD)
  return id
}

export function buildLabContext(pageUrl: string, ids: { taskId: string; executorId: string }): NativeTaskContext | null {
  let url: URL
  try {
    url = new URL(pageUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname === '') return null
  return {
    task_id: ids.taskId,
    contracts: { name: CONTRACT_NAME, major: CONTRACT_MAJOR, hash: LAB_CONTRACT_HASH },
    executor_id: ids.executorId,
    spec: {
      task_id: ids.taskId,
      created_at: '2026-10-05T00:00:00Z',
      identity: { brand: 'Lab', name: 'Lab item', form: 'powder', strengthPerServing: 24, strengthUnit: 'g', packQuantity: 907, packUnit: 'g', asin: 'B0EXAMPLE1' },
      targets: [
        {
          targetId: 't1',
          marketplace: 'example',
          domain: url.hostname,
          url: url.href,
          entry: 'pdp',
          expectedPriceInr: 2499,
          priceSource: 'live',
          observedAt: '2026-10-05T00:00:00Z',
          packMatch: 'same_pack',
          availability: 'in_stock',
          affiliateDecorated: false,
          policyMode: 'agent',
          scopeHosts: [url.hostname],
        },
      ],
      caps: { quantity: 1, max_unit_price_inr: 2873.85, max_total_inr: 5000, max_steps: 40, max_active_minutes: 15, max_cost_usd: 0.6 },
    },
    settings: { max_total_inr: 3000, auto_pick_address: false, auto_apply_coupon: false },
  }
}

export type LabIds = { taskId: string; toolUseId: string }
export type LabStep = { ok: true; request: StepRequest } | { ok: false; error: string }

export type LabChoice = string | number | boolean
export type LabInput = { kind: 'text' } | { kind: 'number' } | { kind: 'json' } | { kind: 'choice'; values: readonly LabChoice[] }

export interface LabField {
  name: string
  required: boolean
  input: LabInput
}

export interface LabActionForm {
  type: ActionType
  fields: readonly LabField[]
}

export function labActionForm(type: ActionType): LabActionForm {
  const shapes = NativeAction.options.flatMap((option) => {
    const shape: z.core.$ZodShape = option.shape
    return shape.type instanceof z.ZodLiteral && shape.type.values.has(type) ? [shape] : []
  })
  const names = [...new Set(shapes.flatMap((shape) => Object.keys(shape)))].filter((name) => name !== 'type')
  return {
    type,
    fields: names.map((name) => {
      const schemas = shapes.flatMap((shape) => (name in shape ? [shape[name]] : []))
      return {
        name,
        required: schemas.length === shapes.length && schemas.every((schema) => !(schema instanceof z.ZodOptional)),
        input: schemas.map(inputOf).reduce(mergeInputs),
      }
    }),
  }
}

function inputOf(schema: z.core.$ZodType): LabInput {
  if (schema instanceof z.ZodOptional) return inputOf(schema.unwrap())
  if (schema instanceof z.ZodString) return { kind: 'text' }
  if (schema instanceof z.ZodNumber) return { kind: 'number' }
  if (schema instanceof z.ZodEnum) return choiceOf(schema.options)
  if (schema instanceof z.ZodLiteral) return choiceOf([...schema.values])
  return { kind: 'json' }
}

function choiceOf(values: readonly unknown[]): LabInput {
  const choices = values.filter(isChoice)
  return choices.length === values.length ? { kind: 'choice', values: choices } : { kind: 'json' }
}

function isChoice(value: unknown): value is LabChoice {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}

function mergeInputs(a: LabInput, b: LabInput): LabInput {
  if (a.kind === 'choice' && b.kind === 'choice') return { kind: 'choice', values: [...new Set([...a.values, ...b.values])] }
  return a.kind === b.kind ? a : { kind: 'json' }
}

export function buildLabStep(form: LabActionForm, values: Readonly<Record<string, string>>, ids: LabIds): LabStep {
  const action: Record<string, unknown> = { type: form.type }
  for (const field of form.fields) {
    const text = values[field.name] ?? ''
    if (text.trim() === '') continue
    const value = readInput(field.input, text)
    if (!value.ok) return { ok: false, error: `${field.name}: ${value.error}` }
    action[field.name] = value.value
  }
  return checkStep([action], ids)
}

function readInput(input: LabInput, text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  switch (input.kind) {
    case 'text':
      return { ok: true, value: text }
    case 'number': {
      const value = Number(text)
      return Number.isFinite(value) ? { ok: true, value } : { ok: false, error: 'not a number' }
    }
    case 'choice': {
      const value = input.values.find((choice) => String(choice) === text)
      return value === undefined ? { ok: false, error: 'not a choice' } : { ok: true, value }
    }
    case 'json':
      try {
        return { ok: true, value: JSON.parse(text) }
      } catch {
        return { ok: false, error: 'not JSON' }
      }
  }
}

export function parseLabStep(text: string, ids: LabIds): LabStep {
  let actions: unknown
  try {
    actions = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not JSON' }
  }
  return checkStep(actions, ids)
}

function checkStep(actions: unknown, ids: LabIds): LabStep {
  const parsed = parseContract('StepRequest', { task_id: ids.taskId, tool_use_id: ids.toolUseId, actions, deadline_ms: 30000 })
  if (!parsed.ok) return { ok: false, error: parsed.errors.map((error) => `${error.path} ${error.code} ${error.rule}`).join(', ') }
  return { ok: true, request: parsed.value }
}

export function labObserveRequest(taskId: string): ObserveRequest {
  return { task_id: taskId, max_chars: OBSERVATION_MAX_UNITS, deadline_ms: 10_000 }
}

export function isRuntimeSnapshot(snapshot: Pick<PageSnapshot, 'withheld' | 'observation_meta'>): boolean {
  const { fallback } = snapshot.observation_meta
  return snapshot.withheld === undefined && (fallback === undefined || fallback === 'budget')
}

export function recordReplies(native: AgentBrowserNative, record: (text: string) => void): AgentBrowserNative {
  const keep = async (reply: Promise<string>) => {
    const text = await reply
    record(text)
    return text
  }
  return {
    configureTask: (json) => keep(native.configureTask(json)),
    loadUrl: (json) => keep(native.loadUrl(json)),
    observe: (json) => keep(native.observe(json)),
    step: (json) => keep(native.step(json)),
    cancel: (json) => keep(native.cancel(json)),
    clearTask: (json) => keep(native.clearTask(json)),
    getMode: () => keep(native.getMode()),
  }
}

export function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

export interface TimingRun {
  samples: number[]
  excluded: number
}

export async function timeCalls(count: number, call: () => Promise<boolean>, now: () => number): Promise<TimingRun> {
  const samples: number[] = []
  let excluded = 0
  for (let i = 0; i < count; i += 1) {
    const start = now()
    if (await call().catch(() => false)) samples.push(now() - start)
    else excluded += 1
  }
  return { samples, excluded }
}

export function describeTiming(label: string, run: TimingRun): string {
  const sorted = [...run.samples].sort((a, b) => a - b)
  const head = `${label}: measured ${sorted.length}, excluded ${run.excluded}`
  if (sorted.length === 0) return head
  const rank = (percent: number) => ms(sorted[Math.ceil((percent * sorted.length) / 100) - 1])
  return `${head}, p50 ${rank(50)}, p95 ${rank(95)}, min ${ms(sorted[0])}, max ${ms(sorted[sorted.length - 1])}`
}

function ms(value: number): string {
  return `${value.toFixed(1)} ms`
}

export interface SignalsTimingNative {
  timeSignals(json: string): Promise<string>
}

const SignalsTiming = z.object({
  count: z.number().int().nonnegative(),
  not_values: z.number().int().nonnegative(),
  p50_ms: z.number().nonnegative().optional(),
  p95_ms: z.number().nonnegative().optional(),
  max_ms: z.number().nonnegative().optional(),
})
export type SignalsTiming = z.infer<typeof SignalsTiming>

export async function timeNativeSignals(native: SignalsTimingNative, count: number): Promise<SignalsTiming> {
  const parsed = SignalsTiming.safeParse(readEnvelope(await native.timeSignals(JSON.stringify({ count }))))
  if (!parsed.success) throw new AgentBrowserError('invalid_reply')
  return parsed.data
}

export function describeChoreRead(read: ChoreRead): string {
  if (read.kind !== 'read') return `chore read: ${read.kind}`
  const facts = CHORE_FACTS.map((fact) => `${fact} ${String(read.facts[fact])}`).join(', ')
  return `chore read: ${facts}\nidle ${read.idleMs} ms, active ${String(read.active)}, keyboard ${String(read.keyboard)}, loading ${String(read.loading)}`
}

export function describeExternalApp(event: ExternalAppEvent): string {
  return `external app: scheme ${event.scheme}, mode ${event.mode}, outcome ${event.outcome}`
}

export function describeNavBlocked(event: NavBlockedEvent): string {
  return `navigation blocked: reason ${event.reason}`
}

export function describeNativeTiming(label: string, timing: SignalsTiming): string {
  const head = `${label}: calls ${timing.count}, not values ${timing.not_values}`
  if (timing.p50_ms === undefined || timing.p95_ms === undefined || timing.max_ms === undefined) return head
  return `${head}, p50 ${ms(timing.p50_ms)}, p95 ${ms(timing.p95_ms)}, max ${ms(timing.max_ms)}`
}
