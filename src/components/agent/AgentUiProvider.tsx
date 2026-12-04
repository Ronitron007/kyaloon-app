import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactElement, type ReactNode } from 'react'
import * as SecureStore from 'expo-secure-store'
import { AgentBrowserModule } from '../../../modules/agent-browser'
import { useChatContext } from '../chat/ChatProvider'
import { AgentAskSurface } from './AgentAskSurface'
import { surfaceOf, type AgentUiState, type UiAction } from './agent-ui-model'
import { backToChat, openRun } from './agent-routes'
import { agentUiFor, type AgentUiDeps, type AgentUiStore } from './agent-ui-store'
import { consentStoreOf } from './consent-notice'
import { logger } from '../../lib/logger'
import { sameData } from './same-data'

const AgentUiContext = createContext<AgentUiStore | null>(null)

interface AgentUiProviderProps {
  readonly store: AgentUiStore | null
  readonly openChat: (chatId: string) => void
  readonly children: ReactNode
}

export function AgentUiProvider({ store, openChat, children }: AgentUiProviderProps): ReactElement {
  return (
    <AgentUiContext.Provider value={store}>
      {children}
      <AskSurfaceHost openChat={openChat} />
    </AgentUiContext.Provider>
  )
}

function routeOf(state: AgentUiState): string | null {
  return state.route
}

const AskSurfaceHost = memo(function AskSurfaceHost({ openChat }: { readonly openChat: (chatId: string) => void }): ReactElement | null {
  const surface = useAgentUiSelector(surfaceOf, sameData)
  const route = useAgentUiSelector(routeOf)
  const dispatch = useAgentUiDispatch()
  const onOpenChat = useCallback(
    (chatId: string) => {
      openChat(chatId)
      if (route !== null) backToChat()
    },
    [openChat, route],
  )
  return surface === null ? null : <AgentAskSurface surface={surface} onOpenChat={onOpenChat} dispatch={dispatch} />
})

function useSameList(list: readonly string[]): readonly string[] {
  const key = JSON.stringify(list)
  return useMemo(() => list, [key])
}

export function ChatAgentUi({ children }: { readonly children: ReactNode }): ReactElement {
  const { agent, chats, activeChatId, switchConversation } = useChatContext()
  const switchTo = useRef(switchConversation)
  useEffect(() => {
    switchTo.current = switchConversation
  }, [switchConversation])
  const openChat = useCallback((chatId: string) => void switchTo.current(chatId), [])
  const chatIds = useSameList([...chats.keys()])
  return (
    <AgentUiForChat agent={agent} chatIds={chatIds} activeChatId={activeChatId} openChat={openChat}>
      {children}
    </AgentUiForChat>
  )
}

interface AgentUiForChatProps {
  readonly agent: AgentUiDeps['agent'] | null
  readonly chatIds: readonly string[]
  readonly activeChatId: string | null
  readonly openChat: (chatId: string) => void
  readonly children: ReactNode
}

const AgentUiForChat = memo(function AgentUiForChat({ agent, chatIds, activeChatId, openChat, children }: AgentUiForChatProps): ReactElement {
  const store = useMemo(
    () =>
      agent === null
        ? null
        : agentUiFor({
            agent,
            native: AgentBrowserModule,
            consent: consentStoreOf(SecureStore),
            debug: __DEV__,
            now: Date.now,
            openRun,
            backToChat,
    log: (event, fields) => { logger.info(event, fields) },
          }),
    [agent],
  )
  useEffect(() => {
    store?.setChats(chatIds, activeChatId)
  }, [store, chatIds, activeChatId])
  useEffect(
    () => () => {
      if (agent?.phase() === 'stopped') store?.dispose()
    },
    [store, agent],
  )
  return (
    <AgentUiProvider store={store} openChat={openChat}>
      {children}
    </AgentUiProvider>
  )
})

export function useAgentUiStore(): AgentUiStore | null {
  return useContext(AgentUiContext)
}

function useStoreSubscription(store: AgentUiStore | null): (listener: () => void) => () => void {
  return useCallback((listener: () => void) => (store === null ? () => undefined : store.subscribe(listener)), [store])
}

export function useAgentUiState(): AgentUiState | null {
  const store = useAgentUiStore()
  const snapshot = useCallback(() => (store === null ? null : store.getState()), [store])
  return useSyncExternalStore(useStoreSubscription(store), snapshot)
}

export function useAgentUiSelector<T>(select: (state: AgentUiState) => T, isEqual: (a: T, b: T) => boolean = Object.is): T | null {
  const store = useAgentUiStore()
  const snapshot = useMemo(() => {
    let last: { readonly value: T } | null = null
    return (): T | null => {
      if (store === null) return null
      const value = select(store.getState())
      if (last !== null && isEqual(last.value, value)) return last.value
      last = { value }
      return value
    }
  }, [store, select, isEqual])
  return useSyncExternalStore(useStoreSubscription(store), snapshot)
}

export function useAgentUiDispatch(): (action: UiAction) => void {
  const store = useAgentUiStore()
  return useCallback((action: UiAction) => store?.dispatch(action), [store])
}
