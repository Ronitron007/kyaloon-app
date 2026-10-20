import type { ActionStatus, NativeMode } from '../../agent/agent-contracts'
import type { ChoreRead, ModeReply, ModeStamp } from '../../agent/browser/agentBrowser'
import type { AgentPhase, CancelStartOutcome, ControlRequest, StartOutcome, StartRequest, StepView } from '../../agent/client'
import {
  SWAP_INERT_MS,
  EMPTY_SLICE,
  FEED_LIMIT,
  TAKES_USER_HOLD,
  anotherHeld,
  answerOf,
  askKey,
  holdsUser,
  isHeld,
  isIdle,
  liveChat,
  liveTaskIn,
  askOrAnswerOf,
  openStartRequest,
  ruleOf,
  startKey,
  startRequestOf,
  userHold,
  watchedStatus,
  type AgentUiEffect,
  type AgentUiEvent,
  type AgentUiState,
  type AskFamily,
  type AskKey,
  type ChatRead,
  type ChatSlice,
  type Choice,
  type Control,
  type FamilyOutcomes,
  type FeedLine,
  type ModeCall,
  type ModeOwner,
  type OpenAsk,
  type Reduced,
  type StartKey,
  type StartPhase,
  type UserHold,
} from './agent-ui-state'
import { canCancel, canChoose, canFreeResume, canFreeTakeOver, canStart, canTuck, dockKeyOf, minimiseHolds, panelOpenOf, presentationOf, surfaceOf, tuckHolds } from './agent-ui-select'
import { HAND_BACK_MS, choreKeptBy, choreOpened, chorePanelOpened, choreReplied, choreReturning, choreRuleOf, choreSeen, choreWakeAtOf, isChoreReturn, type ChoreRule } from './agent-ui-hand-back'

function unchanged(state: AgentUiState): Reduced {
  return { state, effects: [] }
}

const MODE_EFFECT = { read: 'read_mode', take_over: 'take_over', resume: 'resume' } as const satisfies {
  readonly [C in ModeCall['call']]: AgentUiEffect['type']
}

function openMode(state: AgentUiState, call: ModeCall['call'], owner: ModeOwner): Reduced {
  const seq = state.modeSeq + 1
  return { state: { ...state, modeSeq: seq, modeCall: { seq, call, owner } }, effects: [{ type: MODE_EFFECT[call], seq }] }
}

function held(ask: OpenAsk): OpenAsk {
  switch (ask.family) {
    case 'resolve':
    case 'commit':
      return { ...ask, phase: 'taken_over' }
    case 'payment':
      return { ...ask, phase: 'paying' }
    case 'listing':
    case 'approve':
      return ask
  }
}

function released(ask: OpenAsk): OpenAsk {
  return ask.phase === 'asking' ? ask : { ...ask, phase: 'asking' }
}

function replaceAsk(state: AgentUiState, next: OpenAsk): AgentUiState {
  return { ...state, asks: state.asks.map((ask) => (ask.key === next.key ? next : ask)) }
}

function withControl(state: AgentUiState, control: Control): AgentUiState {
  if (control.mode === 'user' || !state.asks.some(isHeld)) return { ...state, control }
  return { ...state, control, asks: state.asks.map(released) }
}

function withMode(state: AgentUiState, mode: NativeMode): AgentUiState {
  if (mode === 'agent') return withControl(state, { mode: 'agent' })
  return state.control.mode === 'user' ? state : withControl(state, { mode: 'user', hold: null })
}

function withHold(state: AgentUiState, hold: UserHold | null): AgentUiState {
  return withControl(state, { mode: 'user', hold })
}

function stoppedHold(state: AgentUiState): UserHold | null {
  const hold = userHold(state)
  return hold?.kind === 'stopped' ? hold : null
}

function holdAsk(state: AgentUiState, ask: OpenAsk): AgentUiState {
  return withHold(replaceAsk(state, { ...held(ask), notice: null }), stoppedHold(state))
}

function answered(state: AgentUiState, ask: OpenAsk, outcome: FamilyOutcomes[AskFamily], at: number): Reduced {
  const rest: AgentUiState = { ...state, asks: state.asks.filter((candidate) => candidate.key !== ask.key) }
  return {
    state: userHold(rest)?.kind === 'free' ? withHold(rest, null) : rest,
    effects: [{ type: 'answer', key: ask.key, answer: answerOf(ask, outcome, at) }],
  }
}

function askAborted(state: AgentUiState, key: AskKey): Reduced {
  const ask = state.asks.find((candidate) => candidate.key === key)
  if (ask === undefined) return unchanged(state)
  const rest: AgentUiState = { ...state, asks: state.asks.filter((candidate) => candidate.key !== key) }
  return unchanged(isHeld(ask) ? withHold(rest, stoppedHold(state) ?? { kind: 'stopped', chatId: ask.chatId }) : rest)
}

function freeResume(state: AgentUiState): Reduced {
  const hold = userHold(state)
  if (!canFreeResume(state) || hold === null) return unchanged(state)
  return hold.kind === 'free' ? openMode(state, 'resume', { kind: 'free', chatId: hold.chatId }) : unchanged(withHold(state, null))
}

function takesUserHold(ask: OpenAsk): boolean {
  return ask.phase === 'asking' && TAKES_USER_HOLD[ask.family]
}

function askOpened(state: AgentUiState, request: ControlRequest, at: number): Reduced {
  const key = askKey(request.chatId, request.toolUseId)
  if (state.asks.some((ask) => ask.key === key)) return unchanged(state)
  const ask = askOrAnswerOf(request, at)
  if ('tool' in ask) return { state, effects: [{ type: 'answer', key, answer: ask }] }
  const appended: AgentUiState = { ...state, asks: [...state.asks, ask] }
  if (userHold(state) !== null && !state.asks.some(isHeld) && state.modeCall === null && takesUserHold(ask)) return unchanged(holdAsk(appended, ask))
  return unchanged(appended)
}

function choose(state: AgentUiState, key: AskKey, choice: Choice, at: number): Reduced {
  const ask = state.asks.find((candidate) => candidate.key === key)
  if (ask === undefined || !canChoose(state, ask, choice)) return unchanged(state)
  const rule = ruleOf(ask.family, choice)
  if (rule === null) return unchanged(state)
  const owner: ModeOwner = { kind: 'ask', key, chatId: ask.chatId, choice }
  if (rule.kind === 'mode') return openMode(state, rule.call, owner)
  if (rule.before === 'resume_required') return openMode(state, 'resume', owner)
  return answered(state, ask, rule.outcome, at)
}

function modeIs(reply: ModeReply, mode: NativeMode): boolean {
  return reply.kind === 'mode' && reply.mode === mode
}

function askReplied(state: AgentUiState, call: ModeCall, owner: Extract<ModeOwner, { readonly kind: 'ask' }>, reply: ModeReply, confirmed: boolean, at: number): Reduced {
  const ask = state.asks.find((candidate) => candidate.key === owner.key)
  const rule = ask === undefined ? null : ruleOf(ask.family, owner.choice)
  if (ask === undefined || rule === null) {
    const late = !liveTaskIn(state, owner.chatId) && modeIs(reply, 'user') && !holdsUser(state)
    return unchanged(late ? withHold(state, { kind: 'stopped', chatId: owner.chatId }) : state)
  }
  if (rule.kind === 'answer') {
    if (confirmed && modeIs(reply, 'agent')) return answered(state, ask, rule.outcome, at)
    const watch = state.chore
    if (isChoreReturn(watch, ask.key, call.seq)) {
      const chore = choreReplied(watch, reply)
      return unchanged({ ...(chore.step.kind === 'spent' ? replaceAsk(state, { ...ask, notice: 'browser_not_ready' }) : state), chore })
    }
    return unchanged(replaceAsk(state, { ...ask, notice: 'browser_not_ready' }))
  }
  if (rule.call === 'take_over') {
    if (!modeIs(reply, 'user')) return unchanged(replaceAsk(state, { ...ask, notice: 'browser_not_ready' }))
    return unchanged(anotherHeld(state, ask.key) ? replaceAsk(state, { ...released(ask), notice: null }) : holdAsk(state, ask))
  }
  if (modeIs(reply, 'agent')) return unchanged(replaceAsk(state, { ...released(ask), notice: null }))
  return unchanged(replaceAsk(state, { ...ask, notice: 'browser_not_ready' }))
}

function ownerReplied(state: AgentUiState, call: ModeCall, judged: ModeReply, confirmed: boolean, touched: boolean, at: number): Reduced {
  const owner = call.owner
  switch (owner.kind) {
    case 'mount':
      return unchanged(judged.kind === 'mode' ? state : withControl(state, { mode: 'unknown' }))
    case 'handback':
      return unchanged(state.control.mode === 'agent' || touched ? state : withControl(state, { mode: 'unknown' }))
    case 'start':
      return unchanged(modeIs(judged, 'agent') ? state : startNotReady(state, owner.key))
    case 'free':
      if (call.call === 'take_over') return unchanged(modeIs(judged, 'user') ? { ...takenOver(state, owner.chatId), freeNotice: null } : { ...state, freeNotice: 'browser_not_ready' })
      if (call.call === 'resume') return unchanged(modeIs(judged, 'agent') ? { ...state, freeNotice: null } : { ...state, freeNotice: 'browser_not_ready' })
      return unchanged(state)
    case 'ask':
      return askReplied(state, call, owner, judged, confirmed, at)
  }
}

const CALL_TARGET = { read: null, take_over: 'user', resume: 'agent' } as const satisfies { readonly [C in ModeCall['call']]: NativeMode | null }

function newerAction(call: ModeCall, reply: ModeReply): ModeStamp | null {
  const event = call.event
  if (event === undefined) return null
  if (reply.kind === 'mode') return event.gen > reply.gen ? event : null
  return event.mode === CALL_TARGET[call.call] ? null : event
}

function learnedMode(call: ModeCall, newer: ModeStamp | null, reply: ModeReply): ModeStamp | null {
  if (newer !== null) return newer
  if (reply.kind === 'mode') return { mode: reply.mode, gen: reply.gen }
  return call.event ?? null
}

function modeReplied(state: AgentUiState, seq: number, reply: ModeReply, at: number): Reduced {
  const call = state.modeCall
  if (call === null || call.seq !== seq) return unchanged(state)
  const newer = newerAction(call, reply)
  const judged: ModeReply = newer === null ? reply : { kind: 'mode', ...newer }
  const learned = learnedMode(call, newer, reply)
  const touched = newer?.mode === 'user' || (call.call === 'read' && learned?.mode === 'user' && learned.gen > state.modeGen)
  const replied: AgentUiState = { ...state, modeCall: null, modeGen: learned?.gen ?? state.modeGen }
  const owned = ownerReplied(learned === null ? replied : withMode(replied, learned.mode), call, judged, newer === null, touched, at)
  if (!touched || holdsUser(owned.state)) return owned
  return { state: takenOver(owned.state, liveChat(owned.state)), effects: owned.effects }
}

function takenOver(state: AgentUiState, chatId: string | null): AgentUiState {
  const target = state.asks.find(takesUserHold)
  if (target !== undefined) return holdAsk(state, target)
  return withHold(state, chatId === null ? null : { kind: 'free', chatId })
}

function knownGen(state: AgentUiState): number {
  return state.modeCall?.event?.gen ?? state.modeGen
}

function modeChanged(state: AgentUiState, stamp: ModeStamp): Reduced {
  if (stamp.gen <= knownGen(state)) return unchanged(state)
  const call = state.modeCall
  if (call !== null) return unchanged({ ...state, modeCall: { ...call, event: stamp } })
  const known: AgentUiState = { ...state, modeGen: stamp.gen }
  if (stamp.mode === state.control.mode) return unchanged(known)
  if (stamp.mode === 'agent') return unchanged(withControl(known, { mode: 'agent' }))
  return unchanged(takenOver(known, liveChat(known)))
}

function freeTakeOver(state: AgentUiState): Reduced {
  const presentation = presentationOf(state)
  if (presentation.kind !== 'watch' || !canFreeTakeOver(state, presentation.chatId)) return unchanged(state)
  return openMode(state, 'take_over', { kind: 'free', chatId: presentation.chatId })
}

function stepOutcome(step: StepView): ActionStatus {
  return step.results.find((result) => result.status !== 'ok')?.status ?? 'ok'
}

function sliceOf(slice: ChatSlice, read: ChatRead): ChatSlice {
  const taskId = read.task?.task_id ?? null
  if (taskId !== slice.feedTaskId) return { task: read.task, feedTaskId: taskId, feed: [], seenStepId: read.step?.toolUseId ?? null }
  const current = read.task === slice.task ? slice : { ...slice, task: read.task }
  if (read.step === null || read.step.toolUseId === slice.seenStepId) return current
  const line: FeedLine = { toolUseId: read.step.toolUseId, statusLine: read.step.statusLine, outcome: stepOutcome(read.step) }
  return { ...current, feed: [...current.feed, line].slice(-FEED_LIMIT), seenStepId: read.step.toolUseId }
}

function snapshot(state: AgentUiState, agent: AgentPhase, reads: readonly ChatRead[]): Reduced {
  let chats: Map<string, ChatSlice> | null = null
  for (const read of reads) {
    const slice = (chats ?? state.chats).get(read.chatId) ?? EMPTY_SLICE
    const next = sliceOf(slice, read)
    if (next === slice) continue
    chats ??= new Map(state.chats)
    chats.set(read.chatId, next)
  }
  const consent = agent !== 'running' && state.consent.openFor !== null ? { ...state.consent, openFor: null } : state.consent
  if (chats === null && agent === state.agent && consent === state.consent) return unchanged(state)
  return unchanged({ ...state, agent, chats: chats ?? state.chats, consent })
}

function sameChats(state: AgentUiState, chatIds: readonly string[], activeChatId: string | null): boolean {
  return state.activeChat === activeChatId && state.knownChats.length === chatIds.length && state.knownChats.every((chatId, i) => chatId === chatIds[i])
}

function choreRead(state: AgentUiState, seq: number, read: ChoreRead, at: number): Reduced {
  const watch = state.chore
  if (watch === null || watch.reading !== seq) return unchanged(state)
  const seen = choreSeen(watch, read, at, state)
  const next: AgentUiState = { ...state, chore: seen.watch }
  if (!seen.returns) return unchanged(next)
  const opened = choose(next, watch.key, 'resume', at)
  const call = opened.state.modeCall
  if (opened.state === next || call === null) return unchanged(next)
  return {
    state: { ...opened.state, chore: choreReturning(seen.watch, call.seq) },
    effects: opened.effects.map((effect): AgentUiEffect => (effect.type === 'resume' ? { ...effect, quietMs: HAND_BACK_MS.idle } : effect)),
  }
}

function keepControl(state: AgentUiState, key: AskKey): Reduced {
  const watch = state.chore
  if (watch === null) return unchanged(state)
  const kept = choreKeptBy(watch, key)
  return kept === watch ? unchanged(state) : unchanged({ ...state, chore: kept })
}

function dockToggled(state: AgentUiState, at: number): Reduced {
  const key = dockKeyOf(state)
  if (key === null) return unchanged(state)
  if (panelOpenOf(state)) return unchanged({ ...state, dock: { ...state.dock, panel: null } })
  return unchanged({ ...state, dock: { ...state.dock, panel: { key, openedAt: at } }, chore: state.chore === null ? null : chorePanelOpened(state.chore) })
}

function dockClosed(state: AgentUiState): Reduced {
  return state.dock.panel === null ? unchanged(state) : unchanged({ ...state, dock: { ...state.dock, panel: null } })
}

function watchTapped(state: AgentUiState, at: number): Reduced {
  if (panelOpenOf(state)) return unchanged({ ...state, dock: { ...state.dock, panel: null, closedAt: at } })
  const closedAt = state.dock.closedAt
  if (closedAt !== null && Math.abs(at - closedAt) < SWAP_INERT_MS) return unchanged(state)
  return freeTakeOver(state)
}

function pageTucked(state: AgentUiState): Reduced {
  const key = dockKeyOf(state)
  if (key === null || !canTuck(state)) return unchanged(state)
  const tucked: AgentUiState = { ...state, dock: { ...state.dock, panel: null, tucked: key } }
  return { state: tucked, effects: state.route === null ? [] : [{ type: 'back_to_chat' }] }
}

function untucked(state: AgentUiState): AgentUiState {
  return state.dock.tucked === null ? state : { ...state, dock: { ...state.dock, tucked: null } }
}

function pageShown(state: AgentUiState, chatId: string, at: number): Reduced {
  if (!watchedStatus(state, chatId)) return unchanged(state)
  const shownAt = state.dock.shownAt
  if (state.route !== null || (shownAt !== null && Math.abs(at - shownAt) < SWAP_INERT_MS)) return unchanged(untucked(state))
  const shown = untucked(state)
  return { state: { ...shown, dock: { ...shown.dock, shownAt: at } }, effects: [{ type: 'open_run', chatId }] }
}

function routeFocused(state: AgentUiState, chatId: string): Reduced {
  return state.route === chatId ? unchanged(state) : unchanged(untucked({ ...state, route: chatId }))
}

function askMinimised(state: AgentUiState, key: AskKey): Reduced {
  const surface = surfaceOf(state)
  if (surface.kind !== 'ask' || surface.ask.key !== key || !surface.canMinimise) return unchanged(state)
  const next: AgentUiState = { ...state, dock: { ...state.dock, tucked: null, minimised: key } }
  return { state: next, effects: presentationOf(next).kind === 'hidden' ? [{ type: 'open_run', chatId: surface.ask.chatId }] : [] }
}

function askRestored(state: AgentUiState, key: AskKey): Reduced {
  return state.dock.minimised === key ? unchanged({ ...state, dock: { ...state.dock, minimised: null } }) : unchanged(state)
}

function rowOf(state: AgentUiState, event: AgentUiEvent): Reduced {
  switch (event.type) {
    case 'ask_opened':
      return askOpened(state, event.request, event.at)
    case 'ask_aborted':
      return askAborted(state, event.key)
    case 'choose':
      return choose(state, event.key, event.choice, event.at)
    case 'mode_replied':
      return modeReplied(state, event.seq, event.reply, event.at)
    case 'mode_changed':
      return modeChanged(state, { mode: event.mode, gen: event.gen })
    case 'free_take_over':
      return freeTakeOver(state)
    case 'free_resume':
      return freeResume(state)
    case 'view_mounted':
      return state.modeCall === null ? openMode(state, 'read', { kind: 'mount' }) : unchanged(state)
    case 'snapshot':
      return snapshot(state, event.agent, event.chats)
    case 'chats_known':
      return sameChats(state, event.chatIds, event.activeChatId) ? unchanged(state) : unchanged({ ...state, knownChats: event.chatIds, activeChat: event.activeChatId })
    case 'route_focused':
      return routeFocused(state, event.chatId)
    case 'route_blurred':
      return state.route === event.chatId ? unchanged({ ...state, route: null }) : unchanged(state)
    case 'start_tapped':
      return startTapped(state, event.chatId, event.toolUseId)
    case 'cancel_tapped':
      return cancelTapped(state, event.chatId, event.toolUseId)
    case 'consent_agreed':
      return consentAgreed(state)
    case 'consent_declined':
      return state.consent.openFor === null ? unchanged(state) : unchanged({ ...state, consent: { ...state.consent, openFor: null } })
    case 'consent_saved':
      return consentSaved(state, event.ok)
    case 'consent_loaded':
      return state.consent.grant === 'loading' ? unchanged({ ...state, consent: { ...state.consent, grant: event.granted ? 'granted' : 'absent' } }) : unchanged(state)
    case 'start_settled':
      return startSettled(state, event.key, event.chatId, event.outcome)
    case 'cancel_settled':
      return cancelSettled(state, event.key, event.outcome)
    case 'chore_read':
      return choreRead(state, event.seq, event.read, event.at)
    case 'keep_control':
      return keepControl(state, event.key)
    case 'dock_toggled':
      return dockToggled(state, event.at)
    case 'dock_closed':
      return dockClosed(state)
    case 'watch_tapped':
      return watchTapped(state, event.at)
    case 'page_tucked':
      return pageTucked(state)
    case 'page_shown':
      return pageShown(state, event.chatId, event.at)
    case 'ask_minimised':
      return askMinimised(state, event.key)
    case 'ask_restored':
      return askRestored(state, event.key)
    case 'clock':
      return unchanged(state)
  }
}

function withStart(state: AgentUiState, key: StartKey, phase: StartPhase): AgentUiState {
  const starts = new Map(state.starts)
  starts.set(key, phase)
  return { ...state, starts }
}

function requestFor(state: AgentUiState, key: StartKey): StartRequest | null {
  for (const [chatId, slice] of state.chats) {
    const request = startRequestOf(chatId, slice.task)
    if (request !== null && startKey(chatId, request.toolUseId) === key) return request
  }
  return null
}

function startNotReady(state: AgentUiState, key: StartKey): AgentUiState {
  const phase = state.starts.get(key)
  return phase?.kind === 'starting' && phase.wait === 'mode' ? withStart(state, key, { kind: 'idle', failure: { kind: 'unavailable', reason: 'not_ready' } }) : state
}

type WaitingStart = Extract<StartPhase, { readonly wait: 'consent' | 'mode' }>

function waitingFor(state: AgentUiState, wait: WaitingStart['wait']): readonly (readonly [StartKey, WaitingStart])[] {
  return [...state.starts].flatMap(([key, phase]) => (phase.kind === 'starting' && phase.wait !== 'worker' && phase.wait === wait ? [[key, phase] as const] : []))
}

const NO_OPEN_START: StartPhase = { kind: 'idle', failure: { kind: 'unavailable', reason: 'no_open_start' } }

function startsSent(reduced: Reduced): Reduced {
  if (reduced.state.agent !== 'running' || reduced.state.modeCall !== null) return reduced
  const waiting = waitingFor(reduced.state, 'mode').map(([key, phase]) => [key, openStartRequest(reduced.state, phase.chatId, phase.toolUseId)] as const)
  const state = waiting.reduce((next, [key, request]) => (request === null ? withStart(next, key, NO_OPEN_START) : next), reduced.state)
  const open = waiting.flatMap(([key, request]) => (request === null ? [] : [[key, request] as const]))
  const [first] = open
  if (first === undefined || holdsUser(state)) return { state, effects: reduced.effects }
  if (state.control.mode === 'unknown') {
    const resume = openMode(state, 'resume', { kind: 'start', key: first[0] })
    return { state: resume.state, effects: [...reduced.effects, ...resume.effects] }
  }
  if (state.control.mode !== 'agent') return { state, effects: reduced.effects }
  const sent = open.reduce((next, [key]) => withStart(next, key, { kind: 'starting', wait: 'worker' }), state)
  return { state: sent, effects: [...reduced.effects, ...open.map(([key, request]): AgentUiEffect => ({ type: 'start', key, request }))] }
}

function startTapped(state: AgentUiState, chatId: string, toolUseId: string): Reduced {
  const key = startKey(chatId, toolUseId)
  if (!canStart(state, chatId, toolUseId)) return unchanged(state)
  if (!state.consent.noticeReady) return unchanged(withStart(state, key, { kind: 'idle', failure: { kind: 'consent_unavailable' } }))
  if (state.consent.grant === 'absent') return unchanged({ ...state, consent: { ...state.consent, openFor: key } })
  return unchanged(withStart(state, key, { kind: 'starting', wait: 'mode', chatId, toolUseId }))
}

function consentAgreed(state: AgentUiState): Reduced {
  const key = state.consent.openFor
  if (key === null) return unchanged(state)
  const closed: AgentUiState = { ...state, consent: { ...state.consent, openFor: null } }
  const request = requestFor(state, key)
  const next = request === null || !isIdle(state.starts.get(key)) ? closed : withStart(closed, key, { kind: 'starting', wait: 'consent', chatId: request.chatId, toolUseId: request.toolUseId })
  return { state: next, effects: [{ type: 'save_consent' }] }
}

function consentSaved(state: AgentUiState, ok: boolean): Reduced {
  const waiting = waitingFor(state, 'consent')
  if (!ok) return unchanged(waiting.reduce((next, [key]) => withStart(next, key, { kind: 'idle', failure: { kind: 'consent_save_failed' } }), state))
  const granted: AgentUiState = { ...state, consent: { ...state.consent, grant: 'granted' } }
  return unchanged(waiting.reduce((next, [key, phase]) => withStart(next, key, { ...phase, wait: 'mode' }), granted))
}

function startSettled(state: AgentUiState, key: StartKey, chatId: string, outcome: StartOutcome): Reduced {
  const phase = state.starts.get(key)
  switch (outcome.kind) {
    case 'started': {
      if (phase === undefined || phase.kind === 'done') return unchanged(state)
      const next = withStart(state, key, { kind: 'done', outcome: phase.kind === 'starting' ? 'started' : 'cancel_late' })
      return { state: next, effects: [{ type: 'open_run', chatId }] }
    }
    case 'cancelled':
      return phase?.kind === 'starting' || phase?.kind === 'cancelling' ? unchanged(withStart(state, key, { kind: 'done', outcome: 'cancelled' })) : unchanged(state)
    case 'refused':
    case 'unavailable':
      return phase?.kind === 'starting' ? unchanged(withStart(state, key, { kind: 'idle', failure: outcome })) : unchanged(state)
  }
}

function cancelTapped(state: AgentUiState, chatId: string, toolUseId: string): Reduced {
  const key = startKey(chatId, toolUseId)
  if (!canCancel(state, key)) return unchanged(state)
  const cancelling = withStart(state, key, { kind: 'cancelling' })
  const next = state.consent.openFor === key ? { ...cancelling, consent: { ...cancelling.consent, openFor: null } } : cancelling
  return { state: next, effects: [{ type: 'cancel_start', key, chatId, toolUseId }] }
}

const CANCEL_PHASE = {
  cancelled: { kind: 'done', outcome: 'cancelled' },
  already_answered: { kind: 'idle', failure: null },
  unavailable: { kind: 'idle', failure: { kind: 'cancel_failed' } },
} as const satisfies { readonly [O in CancelStartOutcome]: StartPhase }

function cancelSettled(state: AgentUiState, key: StartKey, outcome: CancelStartOutcome): Reduced {
  return state.starts.get(key)?.kind === 'cancelling' ? unchanged(withStart(state, key, CANCEL_PHASE[outcome])) : unchanged(state)
}

function heldChore(state: AgentUiState): { readonly ask: OpenAsk; readonly rule: ChoreRule } | null {
  for (const ask of state.asks) {
    const rule = isHeld(ask) ? choreRuleOf(ask) : null
    if (rule !== null) return { ask, rule }
  }
  return null
}

function choreKept(reduced: Reduced, event: AgentUiEvent): Reduced {
  const state = reduced.state
  const held = heldChore(state)
  const watch = held === null ? null : state.chore?.key === held.ask.key ? state.chore : choreOpened(held.ask.key, held.rule, event.at)
  const kept: Reduced = watch === state.chore ? reduced : { state: { ...state, chore: watch }, effects: reduced.effects }
  const wakeAt = choreWakeAtOf(kept.state)
  if (watch === null || event.type !== 'clock' || wakeAt === null || event.at < wakeAt) return kept
  const seq = state.choreSeq + 1
  return { state: { ...kept.state, chore: { ...watch, reading: seq }, choreSeq: seq }, effects: [...reduced.effects, { type: 'read_chore', seq }] }
}

function pageKept(reduced: Reduced): Reduced {
  const state = reduced.state
  const hold = userHold(state)
  if (hold?.kind !== 'free' || liveTaskIn(state, hold.chatId)) return reduced
  return { state: withHold(state, { kind: 'stopped', chatId: hold.chatId }), effects: reduced.effects }
}

function handedBack(reduced: Reduced): Reduced {
  const state = reduced.state
  if (state.agent !== 'running' || state.control.mode !== 'user' || state.modeCall !== null || holdsUser(state)) return reduced
  const handback = openMode(state, 'resume', { kind: 'handback' })
  return { state: handback.state, effects: [...handback.effects, ...reduced.effects] }
}

function switchKept(state: AgentUiState): AgentUiState {
  const { tucked, minimised } = state.dock
  const keptTuck = tucked !== null && !tuckHolds(state, tucked) ? null : tucked
  const keptMinimise = minimised !== null && !minimiseHolds(state, minimised) ? null : minimised
  return keptTuck === tucked && keptMinimise === minimised ? state : { ...state, dock: { ...state.dock, tucked: keptTuck, minimised: keptMinimise } }
}

function dockKept(reduced: Reduced): Reduced {
  const state = switchKept(reduced.state)
  const panel = state.dock.panel
  if (panel !== null && panel.key !== dockKeyOf(state)) return { state: { ...state, dock: { ...state.dock, panel: null } }, effects: reduced.effects }
  return state === reduced.state ? reduced : { state, effects: reduced.effects }
}

export function reduceAgentUi(state: AgentUiState, event: AgentUiEvent): Reduced {
  return dockKept(startsSent(handedBack(pageKept(choreKept(rowOf(state, event), event)))))
}
