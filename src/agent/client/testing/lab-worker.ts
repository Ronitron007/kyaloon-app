import { parseContract, submissionDigestInput, type BrowserStep } from '../../agent-contracts'
import { buildLabContext, labTaskId } from '../../browser/lab'
import { createFakeWorker, type WorkerOut } from './fake-worker'

const LAB_PAGE_URL = 'https://example.com/'

const LAB_STEP: BrowserStep = {
  status_line: 'Read the page and scroll',
  actions: [{ type: 'get_page_info' }, { type: 'scroll', direction: 'down' }],
}

export const LAB_COMMANDS = ['task', 'step', 'step-drop-ack', 'status'] as const

type LabCommand = (typeof LAB_COMMANDS)[number]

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

  const createTask = (): readonly WorkerOut[] => {
    const context = buildLabContext(LAB_PAGE_URL, { taskId: labTaskId(options.random), executorId: options.newId() })
    if (context === null) throw new Error(`the lab page ${LAB_PAGE_URL} is not an https URL`)
    const out = worker.createTask(context.spec)
    const startId = worker.taskState()?.pending?.tool_use_id
    if (startId !== undefined) issued.push(startId)
    write({ command: 'task', task_id: context.spec.task_id, tool_use_id: startId ?? null })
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

  const run = (command: LabCommand): readonly WorkerOut[] => {
    switch (command) {
      case 'task':
        return createTask()
      case 'step':
        return issueStep(false)
      case 'step-drop-ack':
        return issueStep(true)
      case 'status':
        return status()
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
      const name = line.trim()
      if (!isLabCommand(name)) {
        write({ command: name, error: `use one of: ${LAB_COMMANDS.join(', ')}` })
        return []
      }
      try {
        return sent(run(name))
      } catch (error) {
        write({ command: name, error: errorText(error) })
        return []
      }
    },
  }
}
