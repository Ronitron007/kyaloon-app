import {
  parseContract,
  submissionDigestInput,
  type BrowserStep,
  type ConfirmListingInput,
  type RequestHandoffInput,
  type StopAtPaymentInput,
} from '../../agent-contracts'
import { buildLabContext, labTaskId } from '../../browser/lab'
import { APPROVAL_SEEDS, HANDOFF_SEEDS, LISTING_SEEDS, PAYMENT_SEEDS, TALL_SEEDS } from './control-seeds'
import { createFakeWorker, type WorkerOut } from './fake-worker'

const LAB_PAGE_URL = 'https://example.com/'

const TASK_URL_USAGE = 'task <https url>'

const LAB_STEP: BrowserStep = {
  status_line: 'Read the page and scroll',
  actions: [{ type: 'get_page_info' }, { type: 'scroll', direction: 'down' }],
}

export const LAB_COMMANDS = ['task', 'step', 'step-drop-ack', 'status', 'listing', 'handoff', 'approval', 'pay'] as const

export type LabCommand = (typeof LAB_COMMANDS)[number]

export interface LabLine {
  readonly name: LabCommand
  readonly args: readonly string[]
}

type ControlCall =
  | { readonly tool: 'confirm_listing'; readonly input: ConfirmListingInput }
  | { readonly tool: 'request_handoff'; readonly input: RequestHandoffInput }
  | { readonly tool: 'stop_at_payment'; readonly input: StopAtPaymentInput }

type LabCall = { readonly kind: 'task'; readonly url: string } | { readonly kind: 'step' | 'step-drop-ack' | 'status' } | ({ readonly kind: 'control' } & ControlCall)

interface LabUsage {
  readonly line: LabLine
  readonly call: LabCall
}

function usages<I>(name: LabCommand, seeds: Readonly<Record<string, I>>, call: (input: I) => ControlCall): LabUsage[] {
  return Object.entries(seeds).map(([key, input]) => ({ line: { name, args: [key] }, call: { kind: 'control', ...call(input) } }))
}

const LAB_USAGES: readonly LabUsage[] = [
  { line: { name: 'task', args: [] }, call: { kind: 'task', url: LAB_PAGE_URL } },
  { line: { name: 'step', args: [] }, call: { kind: 'step' } },
  { line: { name: 'step-drop-ack', args: [] }, call: { kind: 'step-drop-ack' } },
  { line: { name: 'status', args: [] }, call: { kind: 'status' } },
  ...usages('listing', LISTING_SEEDS, (input) => ({ tool: 'confirm_listing', input })),
  { line: { name: 'listing', args: ['tall'] }, call: { kind: 'control', tool: 'confirm_listing', input: TALL_SEEDS.listing } },
  ...usages('handoff', HANDOFF_SEEDS, (input) => ({ tool: 'request_handoff', input })),
  ...usages('approval', APPROVAL_SEEDS, (input) => ({ tool: 'request_handoff', input })),
  { line: { name: 'pay', args: [] }, call: { kind: 'control', tool: 'stop_at_payment', input: PAYMENT_SEEDS.plain } },
  { line: { name: 'pay', args: ['flagged'] }, call: { kind: 'control', tool: 'stop_at_payment', input: PAYMENT_SEEDS.flagged } },
  { line: { name: 'pay', args: ['tall'] }, call: { kind: 'control', tool: 'stop_at_payment', input: TALL_SEEDS.payment } },
]

function usageText(line: LabLine): string {
  return [line.name, ...line.args].join(' ')
}

function usageLines(usage: LabUsage): readonly string[] {
  return usage.call.kind === 'task' ? [usageText(usage.line), TASK_URL_USAGE] : [usageText(usage.line)]
}

export const LAB_USAGE_LINES: readonly string[] = LAB_USAGES.flatMap(usageLines)

export function parseLabLine(line: string): LabLine | null {
  const [name, ...args] = line.trim().split(/\s+/)
  if (name === undefined || !isLabCommand(name)) return null
  return { name, args }
}

function taskUrlOf(line: LabLine): string | null {
  const [text, ...rest] = line.args
  if (line.name !== 'task' || text === undefined || rest.length > 0) return null
  try {
    const url = new URL(text)
    return url.protocol === 'https:' && url.hostname !== '' ? url.href : null
  } catch {
    return null
  }
}

function findUsage(line: LabLine): LabUsage | undefined {
  const url = taskUrlOf(line)
  if (url !== null) return { line, call: { kind: 'task', url } }
  const text = usageText(line)
  return LAB_USAGES.find((usage) => usageText(usage.line) === text)
}

function allowedFor(line: LabLine | null): string {
  if (line === null) return LAB_COMMANDS.join(', ')
  return LAB_USAGES.filter((usage) => usage.line.name === line.name)
    .flatMap(usageLines)
    .join(', ')
}

export interface LabWorkerOptions {
  readonly chatId: string
  readonly newId: () => string
  readonly now: () => number
  readonly random: () => number
  readonly log: (line: string) => void
}

export interface LabWorker {
  readonly chatId: string
  connect(): WorkerOut
  receive(connectionId: string, text: string): readonly WorkerOut[]
  disconnect(connectionId: string): void
  closeCode(connectionId: string): number | null
  command(line: string): readonly WorkerOut[]
}

function isLabCommand(value: string): value is LabCommand {
  return LAB_COMMANDS.some((command) => command === value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function fingerprint(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

function digestOf(frame: unknown): string | undefined {
  const parsed = parseContract('BuyingToolResultFrame', frame)
  return parsed.ok ? fingerprint(submissionDigestInput(parsed.value)) : undefined
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function createLabWorker(options: LabWorkerOptions): LabWorker {
  const worker = createFakeWorker({ chatId: options.chatId, newId: options.newId, now: options.now })
  const issued: string[] = []
  let dropResultOf: string | null = null

  const write = (entry: Record<string, unknown>) => options.log(JSON.stringify({ at: options.now(), ...entry }))
  const sent = (out: readonly WorkerOut[]): readonly WorkerOut[] => {
    for (const item of out) write({ dir: 'out', connection_id: item.connectionId, frame: item.frame })
    return out
  }

  const issueStep = (dropResult: boolean): readonly WorkerOut[] => {
    const { toolUseId, out } = worker.issue('browser_step', LAB_STEP)
    issued.push(toolUseId)
    if (dropResult) dropResultOf = toolUseId
    write({ command: dropResult ? 'step-drop-ack' : 'step', tool_use_id: toolUseId })
    return out
  }

  const createTask = (url: string): readonly WorkerOut[] => {
    const context = buildLabContext(url, { taskId: labTaskId(options.random), executorId: options.newId() })
    if (context === null) throw new Error(`the lab page ${url} is not an https URL`)
    const out = worker.createTask(context.spec)
    const startId = worker.taskState()?.pending?.tool_use_id
    if (startId !== undefined) issued.push(startId)
    write({ command: 'task', url, task_id: context.spec.task_id, tool_use_id: startId ?? null })
    return out
  }

  const status = (): readonly WorkerOut[] => {
    const task = worker.taskState()
    write({
      command: 'status',
      task: task === null ? null : { task_id: task.task_id, status: task.status, revision: task.revision, executor: task.executor, pending: task.pending },
      open_calls: worker.openCalls(),
      answers: Object.fromEntries(issued.map((toolUseId) => [toolUseId, worker.dispositions(toolUseId)])),
    })
    return []
  }

  const issueControl = (command: string, call: ControlCall): readonly WorkerOut[] => {
    const { toolUseId, out } = worker.issue(call.tool, call.input)
    issued.push(toolUseId)
    write({ command, tool: call.tool, tool_use_id: toolUseId })
    return out
  }

  const run = (command: string, call: LabCall): readonly WorkerOut[] => {
    switch (call.kind) {
      case 'task':
        return createTask(call.url)
      case 'step':
        return issueStep(false)
      case 'step-drop-ack':
        return issueStep(true)
      case 'status':
        return status()
      case 'control':
        return issueControl(command, call)
    }
  }

  return {
    chatId: options.chatId,

    connect: () => {
      const ready = worker.openSocket()
      sent([ready])
      return ready
    },

    receive: (connectionId, text) => {
      const frame = readJson(text)
      const digest = digestOf(frame)
      const drop = digest !== undefined && dropResultOf !== null && isRecord(frame) && frame['tool_use_id'] === dropResultOf
      write({ dir: 'in', connection_id: connectionId, frame, ...(digest === undefined ? {} : { digest }), ...(drop ? { dropped: true } : {}) })
      if (drop) {
        dropResultOf = null
        return []
      }
      return sent(worker.receive(connectionId, text))
    },

    disconnect: (connectionId) => {
      worker.closeSocket(connectionId)
    },

    closeCode: (connectionId) => worker.closeCode(connectionId),

    command: (line) => {
      const parsed = parseLabLine(line)
      const usage = parsed === null ? undefined : findUsage(parsed)
      if (usage === undefined) {
        write({ command: line.trim(), error: `use one of: ${allowedFor(parsed)}` })
        return []
      }
      const command = usageText(usage.line)
      try {
        return sent(run(command, usage.call))
      } catch (error) {
        write({ command, error: errorText(error) })
        return []
      }
    },
  }
}
