import {
  DEVICE_WAIT_MS,
  FINAL_TASK_STATUSES,
  HUMAN_WAIT_MS,
  MAX_CLIENT_FRAME_BYTES,
  canonicalJson,
  decideAgentAgreement,
  decideExecutorAuthorization,
  decideSubmission,
  deriveDeviceActivity,
  getCapabilityContract,
  isEligibleTarget,
  normalizeUuid,
  parseContract,
  submissionDigestInput,
  utf8ByteLength,
  validateToolResultForCall,
  type AckDisposition,
  type ActivityStatus,
  type AgentHello,
  type AgentResumeComplete,
  type BuyingErrorCode,
  type BuyingErrorFrame,
  type ControlFacts,
  type DeviceDelivery,
  type JsonObject,
  type PersistedCall,
  type ResumeComplete,
  type SchemaName,
  type TaskFailureCode,
  type TaskSettings,
  type TaskSpec,
  type TaskStartGranted,
  type TaskStartRequest,
  type TaskState,
  type TaskStatus,
  type ToolResultAck,
} from '../../agent-contracts'
import type { ControlTool } from '../api'
import { AGENT_CONTRACT } from '../contract'

export const WORKER_CLOSE = { invalidFrame: 1008, tooMuch: 1009, notOwner: 4403, resumeTimeout: 4408 } as const

export interface WorkerOut {
  readonly connectionId: string
  readonly frame: Record<string, unknown>
}

export type DeviceToolName = 'browser_step' | ControlTool

export interface FakeWorker {
  readonly chatId: string
  openSocket(): WorkerOut
  receive(connectionId: string, text: string): readonly WorkerOut[]
  closeSocket(connectionId: string): void
  closeCode(connectionId: string): number | null
  createTask(spec: TaskSpec): readonly WorkerOut[]
  issue(name: DeviceToolName, input: unknown): { readonly toolUseId: string; readonly out: readonly WorkerOut[] }
  expire(toolUseId: string): readonly WorkerOut[]
  loseNextAck(): void
  openCalls(): readonly string[]
  dispositions(toolUseId: string): readonly string[]
  acceptedPayloads(toolUseId: string): readonly unknown[]
  taskState(): TaskState | null
}

export interface FakeWorkerOptions {
  readonly chatId: string
  readonly newId: () => string
  readonly now: () => number
}

const RESUME_DEADLINE_MS = 15_000
const FRAME_WINDOW_MS = 60_000
const MAX_FRAMES_PER_WINDOW = 60
const MAX_SOCKETS_PER_OWNER = 3
const MAX_TOOL_USE_ID = 128
const TOKEN_SECONDS = 3600

const COPY = {
  unknown_call: 'No open question has this id.',
  bad_frame: 'The answer frame is not valid.',
  turn_conflict: 'This turn id holds other content.',
  result_conflict: 'This question has another answer.',
  invalid_tool_result: 'The answer does not match the question.',
  executor_mismatch: 'This phone does not run this task.',
  task_not_running: 'This task is not running.',
} as const

type GrantErrorCode = 'task_busy' | 'request_conflict' | 'task_not_running' | 'executor_mismatch' | 'contract_mismatch' | 'invalid_frame'

const GRANT_COPY: Readonly<Record<GrantErrorCode, string>> = {
  task_busy: 'Another purchase task holds this account.',
  request_conflict: 'This request id holds other content.',
  task_not_running: 'This task cannot start now.',
  executor_mismatch: 'This phone does not run this task.',
  contract_mismatch: 'Update the app to use buying.',
  invalid_frame: 'The store or the settings are not allowed for this task.',
}

type CallName = 'start_purchase_task' | DeviceToolName
type Frame = Record<string, unknown>
type SendKind = 'control' | 'live' | 'replay'

interface Binding {
  readonly executorId: string
  readonly contractsHash: string
  readonly ready: boolean
}

interface Socket {
  readonly id: string
  readonly resumeDeadline: number
  resumePending: boolean
  windowStart: number
  frames: number
  agent: Binding | null
  open: boolean
  closeCode: number | null
}

interface Call {
  readonly toolUseId: string
  readonly name: CallName
  readonly input: JsonObject
  readonly seq: number
  readonly taskId: string
  readonly runId: string | null
  readonly expiresAt: number
  readonly issued: boolean
  executorId: string | null
  grantRef: string | null
  open: boolean
  outcome: 'accepted' | 'synthetic' | null
  resultDigest: string | null
  resultSeq: number | null
  lateDigest: string | null
  lateNoteSeq: number | null
}

interface Grant {
  readonly requestId: string
  readonly digest: string
  readonly targetId: string
}

interface Task {
  readonly taskId: string
  readonly spec: TaskSpec
  readonly startToolUseId: string
  revision: number
  announced: number
  status: TaskStatus
  failureCode: TaskFailureCode | null
  settings: TaskSettings | null
  activeRunId: string | null
  executorId: string | null
  connectionId: string | null
  grant: Grant | null
}

interface Run {
  readonly triggerSeq: number
  status: 'pending' | 'waiting_input' | 'completed'
}

interface Receipt {
  readonly digest: string
  readonly disposition: AckDisposition
  readonly resultSeq: number | null
}

type TaskEvent =
  | { readonly type: 'grant'; readonly grant: Grant; readonly executorId: string; readonly connectionId: string; readonly settings: TaskSettings }
  | { readonly type: 'started'; readonly runId: string; readonly settings: TaskSettings }
  | {
      readonly type:
        | 'user_cancelled'
        | 'start_mismatch'
        | 'start_invalid'
        | 'expired'
        | 'device_returned'
        | 'device_lost'
        | 'user_turn'
        | 'payment_opened'
        | 'payment_claimed'
        | 'payment_abandoned'
    }

interface Edge {
  readonly to: TaskStatus
  readonly failure?: TaskFailureCode
}

const RUNNING: Edge = { to: 'running' }
const ABANDONED: Edge = { to: 'abandoned' }
const EXPIRED: Edge = { to: 'expired' }
const INTERNAL: Edge = { to: 'failed', failure: 'internal_error' }

const TRANSITIONS: { readonly [S in TaskStatus]: Readonly<Partial<Record<TaskEvent['type'], Edge>>> } = {
  created: {
    grant: { to: 'created' },
    started: RUNNING,
    user_cancelled: ABANDONED,
    start_mismatch: { to: 'failed', failure: 'contract_mismatch' },
    start_invalid: INTERNAL,
    expired: EXPIRED,
  },
  running: { user_cancelled: ABANDONED, user_turn: { to: 'needs_user' }, payment_opened: { to: 'at_payment' }, device_returned: RUNNING, device_lost: EXPIRED },
  needs_user: { user_cancelled: ABANDONED, device_returned: RUNNING, device_lost: EXPIRED },
  at_payment: {
    user_cancelled: ABANDONED,
    payment_abandoned: ABANDONED,
    device_returned: RUNNING,
    payment_claimed: { to: 'awaiting_confirmation' },
    device_lost: EXPIRED,
  },
  user_paying: { user_cancelled: ABANDONED, payment_abandoned: ABANDONED, payment_claimed: { to: 'awaiting_confirmation' }, device_lost: EXPIRED },
  awaiting_confirmation: {},
  ordered: {},
  abandoned: {},
  aborted: {},
  expired: {},
  failed: {},
}

type Closure = { readonly kind: 'accepted'; readonly payload: unknown; readonly runId: string | null } | { readonly kind: 'synthetic'; readonly cause: 'invalid_result' | 'no_response' }

type ClientFrame =
  | { readonly type: 'resume'; readonly last_seq: number; readonly turn_id?: string; readonly agent?: AgentHello }
  | { readonly type: 'user_msg'; readonly turn_id: string }
  | { readonly type: 'tool_result'; readonly turn_id: string; readonly tool_use_id: string; readonly raw: Frame }
  | { readonly type: 'heartbeat'; readonly task_id: string }
  | TaskStartRequest

type Parsed = { readonly ok: true; readonly frame: ClientFrame } | { readonly ok: false; readonly close: number; readonly message: string }

interface Admission {
  readonly ack: ToolResultAck | null
  readonly error: { readonly code: BuyingErrorCode; readonly message: string } | null
  readonly close: number | null
  readonly turnEnd: boolean
}

function isRecord(value: unknown): value is Frame {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined
}

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : undefined
}

function payloadOf(frame: Frame): unknown {
  return field(first(field(first(frame['content']), 'content')), 'json')
}

function isUuid(value: unknown): value is string {
  return parseContract('Uuid', value).ok
}

function hasOnlyKeys(value: Frame, allowed: readonly string[], required: readonly string[] = allowed): boolean {
  const keys = Object.keys(value)
  return keys.every((key) => allowed.includes(key)) && required.every((key) => keys.includes(key))
}

function invalid(message: string): Parsed {
  return { ok: false, close: WORKER_CLOSE.invalidFrame, message }
}

function parseClientFrame(text: string, ready: boolean): Parsed {
  if (text.length > MAX_CLIENT_FRAME_BYTES || utf8ByteLength(text) > MAX_CLIENT_FRAME_BYTES) {
    return { ok: false, close: WORKER_CLOSE.tooMuch, message: 'the frame is larger than 64 KiB' }
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return invalid('the frame is not JSON')
  }
  if (!isRecord(raw)) return invalid('the frame is not an object')
  switch (raw['type']) {
    case 'resume': {
      if ('agent' in raw) {
        const checked = parseContract('AgentResume', raw)
        if (!checked.ok) return invalid('resume.agent is not valid')
        const { last_seq, turn_id, agent } = checked.value
        return { ok: true, frame: { type: 'resume', last_seq, agent, ...(turn_id === undefined ? {} : { turn_id }) } }
      }
      if (!hasOnlyKeys(raw, ['type', 'last_seq', 'turn_id'], ['type', 'last_seq'])) return invalid('resume has unknown fields')
      const lastSeq = raw['last_seq']
      if (typeof lastSeq !== 'number' || !Number.isSafeInteger(lastSeq) || lastSeq < 0) return invalid('resume.last_seq must be a whole number of 0 or more')
      const turnId = raw['turn_id']
      if (turnId === undefined) return { ok: true, frame: { type: 'resume', last_seq: lastSeq } }
      return isUuid(turnId) ? { ok: true, frame: { type: 'resume', last_seq: lastSeq, turn_id: turnId } } : invalid('resume.turn_id must be a uuid')
    }
    case 'user_msg': {
      if (!hasOnlyKeys(raw, ['type', 'turn_id', 'content'])) return invalid('user_msg has unknown fields')
      const turnId = raw['turn_id']
      if (!isUuid(turnId)) return invalid('user_msg.turn_id must be a uuid')
      return Array.isArray(raw['content']) ? { ok: true, frame: { type: 'user_msg', turn_id: turnId } } : invalid('user_msg.content must be an array')
    }
    case 'heartbeat': {
      if (!ready) return invalid('this frame type is not accepted on the direct route')
      const checked = parseContract('HeartbeatFrame', raw)
      return checked.ok ? { ok: true, frame: { type: 'heartbeat', task_id: checked.value.task_id } } : invalid('heartbeat is not valid')
    }
    case 'task_start': {
      if (!ready) return invalid('this frame type is not accepted on the direct route')
      const checked = parseContract('TaskStartRequest', raw)
      return checked.ok ? { ok: true, frame: checked.value } : invalid('task_start is not valid')
    }
    case 'tool_result': {
      const allowed = ready ? ['type', 'turn_id', 'tool_use_id', 'content', 'agent'] : ['type', 'turn_id', 'tool_use_id', 'content']
      if (!hasOnlyKeys(raw, allowed, ['type', 'turn_id', 'tool_use_id', 'content'])) return invalid('tool_result has unknown fields')
      const turnId = raw['turn_id']
      const toolUseId = raw['tool_use_id']
      if (!isUuid(turnId)) return invalid('tool_result.turn_id must be a uuid')
      if (typeof toolUseId !== 'string' || toolUseId.length === 0 || toolUseId.length > MAX_TOOL_USE_ID) return invalid('tool_result.tool_use_id is not valid')
      if (!Array.isArray(raw['content'])) return invalid('tool_result.content must be an array')
      return { ok: true, frame: { type: 'tool_result', turn_id: turnId, tool_use_id: toolUseId, raw } }
    }
    default:
      return invalid('this frame type is not accepted on the direct route')
  }
}

function schemaOf(frame: Frame, socket: Socket): SchemaName {
  switch (frame['type']) {
    case 'session_ready':
      return 'SessionReady'
    case 'resume_begin':
      return 'ResumeBegin'
    case 'resume_complete':
      return 'agent' in frame ? 'AgentResumeComplete' : 'ResumeComplete'
    case 'tool_use':
      return 'agent' in frame ? 'DeviceDelivery' : 'AgentToolUseFrame'
    case 'agent_activity':
      return 'AgentActivityFrame'
    case 'turn_begin':
      return 'TurnBeginFrame'
    case 'turn_end':
      return 'reason' in frame ? 'AgentTurnEndFrame' : 'TurnEndFrame'
    case 'tool_result_ack':
      return 'ToolResultAck'
    case 'task_state':
      return 'TaskStateFrame'
    case 'task_start_granted':
      return 'TaskStartGranted'
    case 'error':
      return socket.agent?.ready === true ? 'BuyingErrorFrame' : 'ChatErrorFrame'
    default:
      throw new Error(`the fake Worker has no schema for ${String(frame['type'])}`)
  }
}

function isFinal(status: TaskStatus): boolean {
  return FINAL_TASK_STATUSES.includes(status)
}

function issueEvent(name: DeviceToolName, input: JsonObject): TaskEvent | null {
  if (name === 'request_handoff') return { type: 'user_turn' }
  if (name === 'confirm_listing') return input['verdict'] === 'exact' ? null : { type: 'user_turn' }
  if (name === 'stop_at_payment') return { type: 'payment_opened' }
  return null
}

function closureEvent(name: CallName, closure: Closure): TaskEvent | null {
  if (name === 'start_purchase_task') {
    if (closure.kind === 'synthetic') return { type: closure.cause === 'invalid_result' ? 'start_invalid' : 'expired' }
    const status = field(closure.payload, 'status')
    if (status === 'cancelled') return { type: 'user_cancelled' }
    if (status === 'contract_mismatch') return { type: 'start_mismatch' }
    const settings = parseContract('TaskSettings', field(closure.payload, 'settings'))
    return status === 'started' && closure.runId !== null && settings.ok ? { type: 'started', runId: closure.runId, settings: settings.value } : null
  }
  if (closure.kind === 'synthetic') {
    if (name === 'stop_at_payment' && closure.cause === 'invalid_result') return null
    return { type: closure.cause === 'invalid_result' ? 'device_returned' : 'device_lost' }
  }
  const answer = field(closure.payload, name === 'confirm_listing' ? 'decision' : 'outcome')
  if (answer === 'cancelled') return { type: 'user_cancelled' }
  if (name !== 'stop_at_payment') return { type: 'device_returned' }
  if (answer === 'confirmation_seen' || answer === 'user_says_ordered') return { type: 'payment_claimed' }
  if (answer === 'user_says_not_ordered' || answer === 'abandoned') return { type: 'payment_abandoned' }
  return { type: 'device_returned' }
}

export function createFakeWorker(options: FakeWorkerOptions): FakeWorker {
  const sockets = new Map<string, Socket>()
  const calls = new Map<string, Call>()
  const tasks = new Map<string, Task>()
  const runs = new Map<string, Run>()
  const receipts = new Map<string, Receipt>()
  const answered = new Map<string, string[]>()
  const accepted = new Map<string, unknown[]>()
  let latestTask: string | null = null
  let maxSeq = 0
  let loseAck = false

  const socketOf = (connectionId: string): Socket => {
    const socket = sockets.get(connectionId)
    if (socket === undefined) throw new Error(`the fake Worker has no connection ${connectionId}`)
    return socket
  }
  const latest = (): Task | null => (latestTask === null ? null : (tasks.get(latestTask) ?? null))
  const callList = (): Call[] => [...calls.values()].sort((a, b) => a.seq - b.seq)
  const openDevice = (): Call[] => callList().filter((call) => call.open && call.name !== 'start_purchase_task')
  const buyingReady = (): Socket[] => [...sockets.values()].filter((socket) => socket.open && socket.agent?.ready === true)
  const note = (toolUseId: string, value: string) => {
    answered.set(toolUseId, [...(answered.get(toolUseId) ?? []), value])
  }

  const checked = (socket: Socket, frame: Frame): WorkerOut => {
    const schema = schemaOf(frame, socket)
    const result = parseContract(schema, frame)
    if (!result.ok) throw new Error(`the fake Worker sent a frame that fails ${schema}: ${JSON.stringify(result.errors)}`)
    return { connectionId: socket.id, frame }
  }
  const emit = (out: WorkerOut[], socket: Socket, frame: Frame, kind: SendKind) => {
    if (!socket.open) return
    if (kind === 'live' && socket.resumePending) return
    out.push(checked(socket, frame))
  }
  const broadcast = (out: WorkerOut[], frame: Frame, to: readonly Socket[] = [...sockets.values()]) => {
    for (const socket of to) emit(out, socket, frame, 'live')
  }
  const close = (socket: Socket, code: number) => {
    socket.closeCode = code
    socket.open = false
  }

  const stableResumeSeq = (): number => {
    const unfinished = [...runs.values()].filter((run) => run.status !== 'completed').map((run) => run.triggerSeq)
    return unfinished.length === 0 ? maxSeq : Math.min(...unfinished) - 1
  }
  const turnStatus = (turnId: string): 'not_found' | 'pending' | 'waiting_input' | 'completed' => runs.get(turnId)?.status ?? 'not_found'

  const pendingOf = (task: Task): TaskState['pending'] => {
    if (isFinal(task.status)) return null
    const open = callList().find((call) => call.open && call.taskId === task.taskId)
    if (open === undefined) return null
    return { tool_use_id: open.toolUseId, name: open.name, phase: open.name === 'start_purchase_task' ? 'start' : 'device', expires_at: open.expiresAt }
  }

  const stateOf = (task: Task): TaskState => {
    const pending = pendingOf(task)
    const grant = task.grant
    const candidate = {
      task_id: task.taskId,
      revision: task.revision,
      contracts: AGENT_CONTRACT,
      status: task.status,
      spec: task.spec,
      settings: task.settings,
      step_count: 0,
      active_run_id: task.activeRunId,
      executor: task.executorId === null ? null : { executor_id: task.executorId, connection_id: task.connectionId },
      pending,
      ...(task.status === 'failed' && task.failureCode !== null ? { failure_code: task.failureCode } : {}),
      ...(task.status === 'created' && grant !== null && pending?.phase === 'start' ? { start_grant: { request_id: grant.requestId, target_id: grant.targetId, expires_at: pending.expires_at } } : {}),
    }
    const parsed = parseContract('TaskState', candidate)
    if (!parsed.ok) throw new Error(`the fake Worker built a TaskState that fails its schema: ${JSON.stringify(parsed.errors)}`)
    return parsed.value
  }

  const apply = (task: Task, event: TaskEvent): boolean => {
    const edge = TRANSITIONS[task.status][event.type]
    if (edge === undefined) return false
    if (event.type === 'grant') {
      if (task.grant !== null) return false
      task.grant = event.grant
      task.executorId = event.executorId
      task.connectionId = event.connectionId
      task.settings = event.settings
    }
    if (event.type === 'started') {
      if (task.grant === null) return false
      task.activeRunId = event.runId
      task.settings = event.settings
    }
    task.status = edge.to
    task.failureCode = edge.to === 'failed' ? (edge.failure ?? 'internal_error') : null
    task.revision += 1
    const run = task.activeRunId === null ? undefined : runs.get(task.activeRunId)
    if (isFinal(edge.to) && run !== undefined) run.status = 'completed'
    return true
  }

  const announce = (out: WorkerOut[]) => {
    const task = latest()
    if (task === null || task.revision <= task.announced) return
    task.announced = task.revision
    broadcast(out, { type: 'task_state', task: stateOf(task) }, buyingReady())
  }

  const sendDeviceCall = (out: WorkerOut[], call: Call, pending: boolean) => {
    const task = tasks.get(call.taskId)
    if (task === undefined || task.executorId === null || task.connectionId === null) return
    const executorId = normalizeUuid(task.executorId)
    const target = sockets.get(task.connectionId)
    if (target === undefined || !target.open || target.resumePending || target.agent?.ready !== true || target.agent.executorId !== executorId) return
    const frame: DeviceDelivery = {
      type: 'tool_use',
      seq: call.seq,
      block: { type: 'tool_use', id: call.toolUseId, name: call.name, input: call.input },
      agent: { task_id: task.taskId, executor_id: executorId, connection_id: target.id, contracts: AGENT_CONTRACT },
      ...(pending ? { pending: true as const } : {}),
    }
    emit(out, target, frame, 'live')
  }

  const replay = (afterSeq: number): { readonly frames: Frame[]; readonly through: number } => {
    const frames: Frame[] = []
    let through = afterSeq
    for (const call of callList()) {
      if (call.seq <= afterSeq || !call.issued) continue
      if (call.name === 'start_purchase_task') {
        frames.push({ type: 'tool_use', seq: call.seq, block: { type: 'tool_use', id: call.toolUseId, name: call.name, input: call.input } })
      } else {
        const status: ActivityStatus = call.open ? 'running' : call.outcome === 'accepted' ? 'complete' : 'error'
        frames.push({ type: 'agent_activity', seq: call.seq, block: deriveDeviceActivity({ id: call.toolUseId, name: call.name, input: call.input }, status) })
      }
      through = Math.max(through, call.seq)
    }
    return { frames, through }
  }

  const onResume = (out: WorkerOut[], socket: Socket, frame: Extract<ClientFrame, { type: 'resume' }>) => {
    if (!socket.resumePending) {
      emit(out, socket, { type: 'error', code: 'invalid_frame', message: 'a socket resumes once' }, 'control')
      close(socket, WORKER_CLOSE.invalidFrame)
      return
    }
    if (frame.last_seq > maxSeq) {
      emit(out, socket, { type: 'error', code: 'invalid_cursor', message: 'last_seq is past the end of this chat' }, 'control')
      return
    }
    const resumeSeq = stableResumeSeq()
    const afterSeq = Math.min(frame.last_seq, resumeSeq)
    const replayed = replay(afterSeq)
    emit(out, socket, { type: 'resume_begin', after_seq: afterSeq }, 'control')
    for (const replayedFrame of replayed.frames) emit(out, socket, replayedFrame, 'replay')
    const turn = frame.turn_id === undefined ? null : { turn_id: frame.turn_id, status: turnStatus(frame.turn_id) }
    const hello = frame.agent
    const negotiated = hello === undefined ? null : decideAgentAgreement({ server: { buying_enabled: true, contracts: AGENT_CONTRACT }, hello })
    const binding: Binding | null =
      hello === undefined || negotiated === null || negotiated.agreement === null
        ? null
        : { executorId: normalizeUuid(hello.executor_id), contractsHash: hello.contracts.hash, ready: negotiated.device_calls }
    const before = latest()
    if (binding?.ready === true && before !== null && !isFinal(before.status) && before.executorId !== null && normalizeUuid(before.executorId) === binding.executorId) {
      before.connectionId = socket.id
    }
    const done: ResumeComplete = { type: 'resume_complete', replayed_through: replayed.through, resume_seq: resumeSeq, turn }
    if (negotiated?.agreement) {
      const task = negotiated.agreement.status === 'ready' && before !== null ? stateOf(before) : null
      const complete: AgentResumeComplete = { ...done, agent: negotiated.agreement, task }
      emit(out, socket, complete, 'control')
    } else {
      emit(out, socket, done, 'control')
    }
    socket.resumePending = false
    if (binding !== null) socket.agent = binding
    redispatch(out, socket)
  }

  const redispatch = (out: WorkerOut[], socket: Socket) => {
    const agent = socket.agent
    if (agent?.ready !== true) return
    for (const call of openDevice()) {
      if (!call.issued || call.executorId === null || normalizeUuid(call.executorId) !== agent.executorId) continue
      const task = tasks.get(call.taskId)
      if (task === undefined || isFinal(task.status) || task.executorId === null || normalizeUuid(task.executorId) !== agent.executorId) continue
      task.connectionId = socket.id
      sendDeviceCall(out, call, true)
    }
  }

  const onHeartbeat = (out: WorkerOut[], socket: Socket, taskId: string) => {
    const task = tasks.get(taskId)
    if (task === undefined || isFinal(task.status)) {
      emit(out, socket, { type: 'error', code: 'task_not_running', message: COPY.task_not_running }, 'control')
      return
    }
    const agent = socket.agent
    if (agent?.ready !== true || task.executorId === null || normalizeUuid(task.executorId) !== agent.executorId || task.connectionId !== socket.id) {
      emit(out, socket, { type: 'error', code: 'executor_mismatch', message: COPY.executor_mismatch }, 'control')
    }
  }

  const grantedFrame = (task: Task, replayed: boolean): TaskStartGranted | null => {
    const startCall = calls.get(task.startToolUseId)
    const grant = task.grant
    if (startCall === undefined || grant === null || task.executorId === null || task.connectionId === null || task.settings === null) return null
    return {
      type: 'task_start_granted',
      request_id: grant.requestId,
      task_id: task.taskId,
      tool_use_id: task.startToolUseId,
      executor_id: task.executorId,
      connection_id: task.connectionId,
      contracts: AGENT_CONTRACT,
      target_id: grant.targetId,
      settings: task.settings,
      expires_at: startCall.expiresAt,
      replayed,
    }
  }

  const decideGrant = (socket: Socket, agent: Binding, req: TaskStartRequest, digest: string): GrantErrorCode | 'grant' | 'replay' => {
    const task = tasks.get(req.task_id)
    if (task === undefined || task.startToolUseId !== req.tool_use_id) return 'task_not_running'
    if (normalizeUuid(req.executor_id) !== agent.executorId) return 'executor_mismatch'
    if (req.contracts.hash !== agent.contractsHash || req.contracts.hash !== AGENT_CONTRACT.hash) return 'contract_mismatch'
    const startCall = calls.get(task.startToolUseId)
    const open = task.status === 'created' && startCall !== undefined && startCall.open && startCall.expiresAt > options.now()
    if (task.grant !== null) {
      if (task.grant.requestId !== normalizeUuid(req.request_id)) return 'task_busy'
      if (task.grant.digest !== digest) return 'request_conflict'
      return open ? 'replay' : 'task_not_running'
    }
    if (!open || startCall === undefined) return 'task_not_running'
    const target = task.spec.targets.find((candidate) => candidate.targetId === req.target_id)
    if (target === undefined || !isEligibleTarget(target) || req.settings.max_total_inr > task.spec.caps.max_total_inr) return 'invalid_frame'
    const requestId = normalizeUuid(req.request_id)
    apply(task, { type: 'grant', grant: { requestId, digest, targetId: req.target_id }, executorId: agent.executorId, connectionId: socket.id, settings: req.settings })
    startCall.grantRef = requestId
    startCall.executorId = agent.executorId
    return 'grant'
  }

  const onTaskStart = (out: WorkerOut[], socket: Socket, req: TaskStartRequest) => {
    const agent = socket.agent
    if (agent?.ready !== true || socket.resumePending) {
      close(socket, WORKER_CLOSE.notOwner)
      return
    }
    const digest = canonicalJson(req)
    const decision = decideGrant(socket, agent, req, digest)
    const task = tasks.get(req.task_id)
    const granted = task !== undefined && (decision === 'grant' || decision === 'replay') ? grantedFrame(task, decision === 'replay') : null
    if (granted !== null) {
      emit(out, socket, granted, 'control')
    } else if (decision !== 'grant' && decision !== 'replay') {
      const owned = task !== undefined && task.startToolUseId === req.tool_use_id
      const error: BuyingErrorFrame = {
        type: 'error',
        code: decision,
        message: GRANT_COPY[decision],
        request_id: normalizeUuid(req.request_id),
        ...(owned ? { task_id: task.taskId, tool_use_id: task.startToolUseId } : {}),
      }
      emit(out, socket, error, 'control')
    }
    announce(out)
  }

  const persistedOf = (call: Call): PersistedCall => {
    const task = tasks.get(call.taskId)
    const grant = task?.grant ?? null
    const facts: ControlFacts =
      task === undefined
        ? {}
        : {
            spec: task.spec,
            contracts: AGENT_CONTRACT,
            ...(call.name === 'start_purchase_task' && grant !== null && task.executorId !== null && task.settings !== null
              ? { grant: { request_id: grant.requestId, executor_id: task.executorId, target_id: grant.targetId, settings: task.settings, contracts: AGENT_CONTRACT } }
              : {}),
          }
    return {
      tool_use_id: call.toolUseId,
      name: call.name,
      input: call.input,
      task_id: call.taskId,
      ...(call.executorId === null ? {} : { executor_id: call.executorId }),
      ...facts,
    }
  }

  const submitterAllowed = (call: Call, socket: Socket, payload: unknown): boolean => {
    const task = tasks.get(call.taskId)
    const phase = call.name === 'start_purchase_task' ? 'start' : 'device'
    const cancels = phase === 'start' && field(payload, 'status') === 'cancelled'
    return (
      decideExecutorAuthorization({
        action: cancels ? 'cancel_start' : 'submit_result',
        submitter: { owner: true, buying_ready: socket.agent?.ready === true, executor_id: socket.agent?.executorId ?? null, connection_id: socket.id },
        call: { phase, state: call.open ? 'pending' : 'closed', granted: phase === 'device' || call.grantRef !== null },
        binding: task !== undefined && task.executorId !== null ? { executor_id: task.executorId, connection_id: task.connectionId } : null,
        original_executor_id: call.executorId,
      }) === 'allow'
    )
  }

  const closePending = (call: Call, raw: Frame, turnId: string, digest: string, valid: boolean): number => {
    maxSeq += 1
    call.open = false
    call.outcome = valid ? 'accepted' : 'synthetic'
    call.resultSeq = maxSeq
    const payload = payloadOf(raw)
    if (valid) {
      call.resultDigest = digest
      accepted.set(call.toolUseId, [...(accepted.get(call.toolUseId) ?? []), payload])
    }
    const human = call.name === 'start_purchase_task'
    if (human && valid) runs.set(turnId, { triggerSeq: maxSeq, status: 'pending' })
    const run = !human && call.runId !== null ? runs.get(call.runId) : undefined
    if (run !== undefined && run.status !== 'completed') run.status = 'pending'
    const task = tasks.get(call.taskId)
    const closure: Closure = valid ? { kind: 'accepted', payload, runId: human ? turnId : call.runId } : { kind: 'synthetic', cause: 'invalid_result' }
    const event = closureEvent(call.name, closure)
    if (task !== undefined && event !== null) apply(task, event)
    return maxSeq
  }

  const fail = (code: BuyingErrorCode, message: string, closeWith: number | null = null): Admission => ({ ack: null, error: { code, message }, close: closeWith, turnEnd: false })

  const admit = (socket: Socket, raw: Frame, turnId: string, toolUseId: string): Admission => {
    const negotiated = socket.agent?.ready === true
    const call = calls.get(toolUseId)
    if (call === undefined) return fail('tool_pending', COPY.unknown_call)
    const bound = call.name !== 'start_purchase_task' || call.grantRef !== null
    const admission = validateToolResultForCall(raw, persistedOf(call))
    if (!admission.ok && admission.stage === 'envelope') return fail('invalid_frame', COPY.bad_frame, WORKER_CLOSE.invalidFrame)
    if (!admission.ok && admission.stage === 'identity') {
      return bound && negotiated ? fail('executor_mismatch', COPY.executor_mismatch) : fail('invalid_frame', COPY.bad_frame, WORKER_CLOSE.invalidFrame)
    }
    const payload = payloadOf(raw)
    if (!submitterAllowed(call, socket, payload)) return fail('executor_mismatch', COPY.executor_mismatch)
    const agent = field(raw, 'agent')
    const taskId = field(agent, 'task_id')
    const executorId = field(agent, 'executor_id')
    const digest = submissionDigestInput({
      tool_use_id: toolUseId,
      ...(typeof taskId === 'string' && typeof executorId === 'string' ? { agent: { task_id: taskId, executor_id: executorId } } : {}),
      content: [{ content: [{ json: payload }] }],
    })
    const submission = normalizeUuid(turnId)
    const receipt = receipts.get(submission)
    const state = call.open ? 'pending' : call.outcome === 'accepted' ? 'accepted' : 'closed_by_server'
    const decision = decideSubmission({
      submission: { turn_id: submission, digest },
      stored: receipt === undefined ? null : { digest: receipt.digest, ack: receipt.disposition },
      turn_id_taken: receipt === undefined && runs.has(turnId),
      call: { state, accepted_digest: state === 'accepted' ? call.resultDigest : null, late_digest: call.lateDigest },
      payload_valid: admission.ok,
    })
    let resultSeq = receipt?.resultSeq ?? null
    if (decision.new_row && state === 'pending') {
      resultSeq = closePending(call, raw, turnId, digest, decision.ack === 'accepted')
    } else if (decision.new_row && decision.ack === 'late_recorded') {
      maxSeq += 1
      call.lateDigest = digest
      call.lateNoteSeq = maxSeq
      resultSeq = maxSeq
    } else if (decision.receipt) {
      resultSeq = decision.ack === 'late_recorded' ? call.lateNoteSeq : call.resultSeq
    }
    if (decision.receipt && decision.ack !== null) receipts.set(submission, { digest, disposition: decision.ack, resultSeq })
    const ack: ToolResultAck | null =
      decision.ack === null
        ? null
        : {
            type: 'tool_result_ack',
            turn_id: turnId,
            tool_use_id: toolUseId,
            disposition: decision.ack,
            result_seq: resultSeq,
            ...(decision.ack === 'rejected' ? { code: 'invalid_tool_result' as const } : {}),
          }
    const error = decision.error === null ? null : { code: decision.error, message: COPY[decision.error] }
    const status = turnStatus(turnId)
    const turnEnd = (decision.ack === 'late_recorded' || decision.ack === 'duplicate') && status !== 'pending'
    return { ack, error, close: null, turnEnd }
  }

  const onToolResult = (out: WorkerOut[], socket: Socket, frame: Extract<ClientFrame, { type: 'tool_result' }>) => {
    const reply = admit(socket, frame.raw, frame.turn_id, frame.tool_use_id)
    note(frame.tool_use_id, reply.ack?.disposition ?? reply.error?.code ?? 'none')
    const lost = loseAck
    loseAck = false
    if (!lost) {
      if (reply.ack !== null) emit(out, socket, reply.ack, 'control')
      if (reply.error !== null) emit(out, socket, { type: 'error', code: reply.error.code, message: reply.error.message, turn_id: frame.turn_id }, 'control')
      if (reply.turnEnd) emit(out, socket, { type: 'turn_end', turn_id: frame.turn_id, seq: maxSeq, resume_seq: stableResumeSeq() }, 'live')
    }
    if (reply.close !== null) close(socket, reply.close)
    announce(out)
  }

  const onUserMsg = (out: WorkerOut[], socket: Socket, turnId: string) => {
    if (callList().some((call) => call.open)) {
      emit(out, socket, { type: 'error', code: 'tool_pending', message: 'answer the open question first', turn_id: turnId }, 'control')
      return
    }
    throw new Error('the fake Worker does not run the model for a user_msg')
  }

  return {
    chatId: options.chatId,

    openSocket: () => {
      if ([...sockets.values()].filter((socket) => socket.open).length >= MAX_SOCKETS_PER_OWNER) throw new Error('connection_limit')
      const now = options.now()
      const socket: Socket = {
        id: options.newId(),
        resumeDeadline: now + RESUME_DEADLINE_MS,
        resumePending: true,
        windowStart: now,
        frames: 0,
        agent: null,
        open: true,
        closeCode: null,
      }
      sockets.set(socket.id, socket)
      return checked(socket, { type: 'session_ready', protocol: 1, connection_id: socket.id, expires_at: Math.floor(now / 1000) + TOKEN_SECONDS, agent: { protocol: 1, contracts: AGENT_CONTRACT } })
    },

    receive: (connectionId, text) => {
      const socket = socketOf(connectionId)
      const out: WorkerOut[] = []
      if (!socket.open) return out
      const now = options.now()
      if (socket.resumePending && now >= socket.resumeDeadline) {
        close(socket, WORKER_CLOSE.resumeTimeout)
        return out
      }
      if (now - socket.windowStart >= FRAME_WINDOW_MS) {
        socket.windowStart = now
        socket.frames = 1
      } else {
        socket.frames += 1
      }
      if (socket.frames > MAX_FRAMES_PER_WINDOW) {
        close(socket, WORKER_CLOSE.tooMuch)
        return out
      }
      const parsed = parseClientFrame(text, socket.agent?.ready === true)
      if (!parsed.ok) {
        if (parsed.close === WORKER_CLOSE.invalidFrame) emit(out, socket, { type: 'error', code: 'invalid_frame', message: parsed.message }, 'control')
        close(socket, parsed.close)
        return out
      }
      const frame = parsed.frame
      if (frame.type === 'resume') {
        onResume(out, socket, frame)
        return out
      }
      if (frame.type === 'heartbeat') {
        onHeartbeat(out, socket, frame.task_id)
        return out
      }
      if (socket.resumePending) {
        const turnId = frame.type === 'task_start' ? undefined : frame.turn_id
        emit(out, socket, { type: 'error', code: 'resume_pending', message: 'send resume before this frame', ...(turnId === undefined ? {} : { turn_id: turnId }) }, 'control')
        return out
      }
      if (frame.type === 'task_start') onTaskStart(out, socket, frame)
      else if (frame.type === 'user_msg') onUserMsg(out, socket, frame.turn_id)
      else onToolResult(out, socket, frame)
      return out
    },

    closeSocket: (connectionId) => {
      socketOf(connectionId).open = false
    },

    closeCode: (connectionId) => socketOf(connectionId).closeCode,

    createTask: (spec) => {
      const current = latest()
      if (current !== null && !isFinal(current.status)) throw new Error('the fake Worker holds a live task')
      if (buyingReady().length === 0) throw new Error('the fake Worker has no buying-ready socket for the Start card')
      const checked = parseContract('TaskSpec', spec)
      if (!checked.ok) throw new Error(`the task spec fails its schema: ${JSON.stringify(checked.errors)}`)
      maxSeq += 1
      const toolUseId = `tu_${maxSeq}_0`
      calls.set(toolUseId, {
        toolUseId,
        name: 'start_purchase_task',
        input: {},
        seq: maxSeq,
        taskId: checked.value.task_id,
        runId: null,
        expiresAt: options.now() + HUMAN_WAIT_MS,
        issued: true,
        executorId: null,
        grantRef: null,
        open: true,
        outcome: null,
        resultDigest: null,
        resultSeq: null,
        lateDigest: null,
        lateNoteSeq: null,
      })
      tasks.set(checked.value.task_id, {
        taskId: checked.value.task_id,
        spec: checked.value,
        startToolUseId: toolUseId,
        revision: 1,
        announced: 0,
        status: 'created',
        failureCode: null,
        settings: null,
        activeRunId: null,
        executorId: null,
        connectionId: null,
        grant: null,
      })
      latestTask = checked.value.task_id
      const out: WorkerOut[] = []
      broadcast(out, { type: 'tool_use', seq: maxSeq, block: { type: 'tool_use', id: toolUseId, name: 'start_purchase_task', input: {} } }, buyingReady())
      announce(out)
      return out
    },

    issue: (name, input) => {
      const task = latest()
      if (task === null) throw new Error('the fake Worker has no task')
      if (openDevice().length > 0) throw new Error('the fake Worker already waits on a device call')
      const contract = getCapabilityContract(name)
      const valid = contract === undefined ? null : parseContract(contract.input, input)
      const json = parseContract('JsonObject', input)
      if (valid === null || !valid.ok || !json.ok) throw new Error(`the ${name} input fails its schema`)
      maxSeq += 1
      const seq = maxSeq
      const toolUseId = `tu_${seq}_0`
      const runId = task.activeRunId
      const run = runId === null ? undefined : runs.get(runId)
      const admits = task.status === 'running' || (task.status === 'at_payment' && name === 'stop_at_payment')
      const issued = admits && task.executorId !== null && task.connectionId !== null && runId !== null && run !== undefined
      const call: Call = {
        toolUseId,
        name,
        input: json.value,
        seq,
        taskId: task.taskId,
        runId,
        expiresAt: options.now() + DEVICE_WAIT_MS,
        issued,
        executorId: task.executorId,
        grantRef: null,
        open: issued,
        outcome: issued ? null : 'synthetic',
        resultDigest: null,
        resultSeq: issued ? null : seq + 1,
        lateDigest: null,
        lateNoteSeq: null,
      }
      calls.set(toolUseId, call)
      const out: WorkerOut[] = []
      if (!issued || runId === null || run === undefined) {
        maxSeq += 1
        return { toolUseId, out }
      }
      const event = task.status === 'running' ? issueEvent(name, json.value) : null
      if (event !== null) apply(task, event)
      run.status = 'waiting_input'
      broadcast(out, { type: 'turn_begin', turn_id: runId, seq: run.triggerSeq })
      broadcast(out, { type: 'agent_activity', seq, block: deriveDeviceActivity({ id: toolUseId, name, input: json.value }, 'running') })
      sendDeviceCall(out, call, false)
      for (const socket of sockets.values()) {
        const end = { type: 'turn_end', turn_id: runId, seq: maxSeq, resume_seq: stableResumeSeq() }
        emit(out, socket, socket.agent?.ready === true ? { ...end, reason: 'waiting_tool' } : end, 'live')
      }
      announce(out)
      return { toolUseId, out }
    },

    expire: (toolUseId) => {
      const call = calls.get(toolUseId)
      if (call === undefined || !call.open) throw new Error(`the fake Worker has no open call ${toolUseId}`)
      maxSeq += 1
      call.open = false
      call.outcome = 'synthetic'
      call.resultSeq = maxSeq
      const run = call.runId === null ? undefined : runs.get(call.runId)
      if (run !== undefined && run.status !== 'completed') run.status = 'pending'
      const task = tasks.get(call.taskId)
      const event = closureEvent(call.name, { kind: 'synthetic', cause: 'no_response' })
      if (task !== undefined && event !== null) apply(task, event)
      const out: WorkerOut[] = []
      announce(out)
      return out
    },

    loseNextAck: () => {
      loseAck = true
    },

    openCalls: () => callList().filter((call) => call.open).map((call) => call.toolUseId),

    dispositions: (toolUseId) => [...(answered.get(toolUseId) ?? [])],

    acceptedPayloads: (toolUseId) => [...(accepted.get(toolUseId) ?? [])],

    taskState: () => {
      const task = latest()
      return task === null ? null : stateOf(task)
    },
  }
}
