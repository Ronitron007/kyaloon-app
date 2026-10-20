import { choreReadOf, modeReplyOf, readModeStamp, type AgentBrowserModeNative } from '../../agent/browser/agentBrowser'
import type { AgentControls, AnswerFor, CancelStartOutcome, ControlAnswer, ControlRequest, ControlTool, StartOutcome, StartRequest } from '../../agent/client'
import { OWNER_VALUES, noticeReady, type ConsentStore } from './consent-notice'
import { askKey, chatsToRead, choreWakeAtOf, initialState, reduceAgentUi, type AgentUiEffect, type AgentUiState, type AskKey, type SystemEvent, type UiAction } from './agent-ui-model'

export interface AgentUiDeps {
  readonly agent: AgentControls & { readonly userId: string }
  readonly native: AgentBrowserModeNative
  readonly consent: ConsentStore
  readonly debug: boolean
  readonly now: () => number
  readonly openRun: (chatId: string) => void
  readonly backToChat: () => void
  readonly log: (event: string, fields: Record<string, unknown>) => void
}

export interface AgentUiStore {
  getState(): AgentUiState
  subscribe(listener: () => void): () => void
  dispatch(action: UiAction): void
  setChats(chatIds: readonly string[], activeChatId: string | null): void
  viewMounted(): void
  dispose(): void
}

export class AskAborted extends Error {
  constructor() {
    super('the ask was aborted')
    this.name = 'AskAborted'
  }
}

function isAnswerFor<T extends ControlTool>(tool: T, answer: ControlAnswer): answer is AnswerFor<T> {
  return answer.tool === tool
}

interface Waiter {
  settle(answer: ControlAnswer): void
  abort(): void
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error
}

export function createAgentUiStore(deps: AgentUiDeps): AgentUiStore {
  let state = initialState(noticeReady(OWNER_VALUES, deps.debug))
  let disposed = false
  const waiters = new Map<AskKey, Waiter[]>()
  const listeners = new Set<() => void>()
  const cleanups: (() => void)[] = []
  let clock: { readonly at: number; readonly timer: ReturnType<typeof setTimeout> } | null = null

  const own = (cleanup: () => void): void => {
    if (disposed) cleanup()
    else cleanups.push(cleanup)
  }

  const dispose = (): void => {
    if (disposed) return
    disposed = true
    for (const cleanup of cleanups.splice(0)) cleanup()
  }

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch (error) {
        deps.log('agent_ui.listener_failed', { error: errorName(error) })
      }
    }
  }

  const apply = (event: UiAction | SystemEvent): void => {
    if (disposed) return
    if (deps.agent.phase() === 'stopped') return dispose()
    const previous = state
    const before = chatsToRead(state)
    const at = deps.now()
    const reduced = reduceAgentUi(state, { ...event, at })
    state = reduced.state
    if (typeof __DEV__ !== 'undefined' && __DEV__) trace(event, state !== previous, at)
    handBackLog(event, previous, state)
    if (reduced.effects.length > 0) void runBatch(reduced.effects)
    armClock()
    if (state !== previous) notify()
    if (chatsToRead(state).some((chatId) => !before.includes(chatId))) readSnapshot()
  }

  const handBackLog = (event: UiAction | SystemEvent, previous: AgentUiState, next: AgentUiState): void => {
    const step = next.chore?.step
    if (step?.kind === 'returning' && previous.chore?.step.kind !== 'returning') deps.log('agent_ui.auto_resume', { key: next.chore?.key, seq: step.seq })
    if (event.type === 'keep_control') deps.log('agent_ui.keep_control', { key: event.key, accepted: step?.kind === 'kept' && previous.chore?.step.kind !== 'kept' })
  }

  const disarmClock = (): void => {
    if (clock !== null) clearTimeout(clock.timer)
    clock = null
  }

  const armClock = (): void => {
    const wakeAt = disposed ? null : choreWakeAtOf(state)
    if (clock?.at === wakeAt) return
    disarmClock()
    if (wakeAt === null) return
    const timer = setTimeout(() => {
      clock = null
      apply({ type: 'clock' })
    }, Math.max(0, wakeAt - deps.now()))
    clock = { at: wakeAt, timer }
  }

  const trace = (event: UiAction | SystemEvent, accepted: boolean, at: number): void => {
    if (event.type === 'choose') deps.log('agent_ui.choice', { key: event.key, choice: event.choice, accepted, at })
    if (event.type === 'mode_changed') deps.log('agent_ui.mode_event', { mode: event.mode, gen: event.gen, accepted, at })
    if (event.type === 'mode_replied') deps.log('agent_ui.mode_reply', { seq: event.seq, reply: event.reply, accepted, at })
  }

  const readSnapshot = (): void => {
    const chats = chatsToRead(state).map((chatId) => ({ chatId, task: deps.agent.task(chatId), step: deps.agent.lastStep(chatId) }))
    apply({ type: 'snapshot', agent: deps.agent.phase(), chats })
  }

  const settle = (key: AskKey, answer: ControlAnswer): void => {
    const list = waiters.get(key) ?? []
    waiters.delete(key)
    for (const waiter of list) waiter.settle(answer)
  }

  const modeReplied = async (seq: number, call: () => Promise<string>): Promise<void> => {
    const reply = await modeReplyOf(new Promise<string>((resolve) => resolve(call())))
    apply({ type: 'mode_replied', seq, reply })
  }

  const choreRead = async (seq: number): Promise<void> => {
    const read = await choreReadOf(new Promise<string>((resolve) => resolve(deps.native.readChore())))
    apply({ type: 'chore_read', seq, read })
  }

  const saveConsent = async (): Promise<void> => {
    try {
      await deps.consent.save(deps.agent.userId, deps.now())
    } catch (error) {
      deps.log('agent_ui.consent_save_failed', { error: errorName(error) })
      return apply({ type: 'consent_saved', ok: false })
    }
    apply({ type: 'consent_saved', ok: true })
  }

  const started = async (request: StartRequest): Promise<StartOutcome> => {
    try {
      return await deps.agent.start(request)
    } catch (error) {
      deps.log('agent_ui.effect_failed', { effect: 'start', error: errorName(error) })
      return { kind: 'unavailable', reason: 'not_ready' }
    }
  }

  const cancelled = async (chatId: string, toolUseId: string): Promise<CancelStartOutcome> => {
    try {
      return await deps.agent.cancelStart(chatId, toolUseId)
    } catch (error) {
      deps.log('agent_ui.effect_failed', { effect: 'cancel_start', error: errorName(error) })
      return 'unavailable'
    }
  }

  const perform = async (effect: AgentUiEffect): Promise<void> => {
    switch (effect.type) {
      case 'answer':
        return settle(effect.key, effect.answer)
      case 'take_over':
        return modeReplied(effect.seq, () => deps.native.takeOver())
      case 'resume': {
        const quietMs = effect.quietMs
        return modeReplied(effect.seq, () => (quietMs === undefined ? deps.native.resume() : deps.native.resume(JSON.stringify({ quiet_ms: quietMs }))))
      }
      case 'read_mode':
        return modeReplied(effect.seq, () => deps.native.getMode())
      case 'start': {
        const phase = state.starts.get(effect.key)
        if (phase?.kind !== 'starting' || phase.wait !== 'worker') return
        return apply({ type: 'start_settled', key: effect.key, chatId: effect.request.chatId, outcome: await started(effect.request) })
      }
      case 'cancel_start':
        return apply({ type: 'cancel_settled', key: effect.key, outcome: await cancelled(effect.chatId, effect.toolUseId) })
      case 'save_consent':
        return saveConsent()
      case 'open_run':
        return deps.openRun(effect.chatId)
      case 'read_chore':
        return choreRead(effect.seq)
      case 'back_to_chat':
        return deps.backToChat()
      default: {
        const unknown: never = effect
        throw new Error(`no runner for the effect ${JSON.stringify(unknown)}`)
      }
    }
  }

  const performed = async (effect: AgentUiEffect): Promise<void> => {
    try {
      await perform(effect)
    } catch (error) {
      deps.log('agent_ui.effect_failed', { effect: effect.type, error: errorName(error) })
    }
  }

  const runBatch = async (effects: readonly AgentUiEffect[]): Promise<void> => {
    for (const effect of effects) {
      if (effect.type === 'start') void performed(effect)
      else await performed(effect)
    }
  }

  function answer<R extends ControlRequest>(request: R, signal: AbortSignal): Promise<AnswerFor<R['tool']>> {
    const key = askKey(request.chatId, request.toolUseId)
    const tool: R['tool'] = request.tool
    return new Promise<AnswerFor<R['tool']>>((resolve, reject) => {
      if (signal.aborted) {
        reject(new AskAborted())
        return
      }
      const onAbort = (): void => {
        const rest = (waiters.get(key) ?? []).filter((other) => other !== waiter)
        if (rest.length === 0) waiters.delete(key)
        else waiters.set(key, rest)
        waiter.abort()
        if (rest.length === 0) apply({ type: 'ask_aborted', key })
      }
      const waiter: Waiter = {
        settle: (given) => {
          signal.removeEventListener('abort', onAbort)
          if (isAnswerFor(tool, given)) return resolve(given)
          deps.log('agent_ui.answer_wrong_tool', { tool, answer: given.tool })
          reject(new Error(`the ${tool} ask got a ${given.tool} answer`))
        },
        abort: () => reject(new AskAborted()),
      }
      waiters.set(key, [...(waiters.get(key) ?? []), waiter])
      signal.addEventListener('abort', onAbort, { once: true })
      apply({ type: 'ask_opened', request })
    })
  }

  own(disarmClock)
  own(deps.agent.attachUi({ answer }))
  own(deps.agent.subscribe(readSnapshot))
  const modeListener = deps.native.addListener('onModeChange', (event) => {
    const stamp = readModeStamp(event)
    if (stamp === null) deps.log('agent_ui.mode_event_invalid', { event: JSON.stringify(event) })
    else apply({ type: 'mode_changed', ...stamp })
  })
  own(() => modeListener.remove())

  void deps.consent.load(deps.agent.userId).then(
    (granted) => apply({ type: 'consent_loaded', granted }),
    (error: unknown) => {
      deps.log('agent_ui.consent_load_failed', { error: errorName(error) })
      apply({ type: 'consent_loaded', granted: false })
    },
  )
  readSnapshot()

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispatch: apply,
    setChats: (chatIds, activeChatId) => apply({ type: 'chats_known', chatIds, activeChatId }),
    viewMounted: () => apply({ type: 'view_mounted' }),
    dispose,
  }
}

const STORES = new WeakMap<AgentUiDeps['agent'], AgentUiStore>()

export function agentUiFor(deps: AgentUiDeps): AgentUiStore {
  const known = STORES.get(deps.agent)
  if (known !== undefined) return known
  const store = createAgentUiStore(deps)
  STORES.set(deps.agent, store)
  return store
}
