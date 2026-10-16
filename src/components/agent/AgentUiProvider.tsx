import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactElement, type ReactNode } from 'react'
import * as SecureStore from 'expo-secure-store'
import { AgentBrowserModule } from '../../../modules/agent-browser'
import { useChatContext } from '../chat/ChatProvider'
import { AgentAskSurface } from './AgentAskSurface'
import { surfaceOf, type AgentUiState, type UiAction } from './agent-ui-model'
import { backToChat, openRun } from './agent-routes'
import { agentUiFor, type AgentUiStore } from './agent-ui-store'
import { consentStoreOf } from './consent-notice'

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

function AskSurfaceHost({ openChat }: { readonly openChat: (chatId: string) => void }): ReactElement | null {
  const state = useAgentUiState()
  const dispatch = useAgentUiDispatch()
  const route = state?.route ?? null
  const onOpenChat = useCallback(
    (chatId: string) => {
      openChat(chatId)
      if (route !== null) backToChat()
    },
    [openChat, route],
  )
  return state === null ? null : <AgentAskSurface surface={surfaceOf(state)} onOpenChat={onOpenChat} dispatch={dispatch} />
}

export function ChatAgentUi({ children }: { readonly children: ReactNode }): ReactElement {
  const { agent, chats, activeChatId, switchConversation } = useChatContext()
  const switchTo = useRef(switchConversation)
  useEffect(() => {
    switchTo.current = switchConversation
  }, [switchConversation])
  const openChat = useCallback((chatId: string) => void switchTo.current(chatId), [])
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
            log: (event, fields) => console.info(event, fields),
          }),
    [agent],
  )
  useEffect(() => {
    store?.setChats([...chats.keys()], activeChatId)
  }, [store, chats, activeChatId])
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
}

export function useAgentUiStore(): AgentUiStore | null {
  return useContext(AgentUiContext)
}

export function useAgentUiState(): AgentUiState | null {
  const store = useAgentUiStore()
  const subscribe = useCallback((listener: () => void) => (store === null ? () => undefined : store.subscribe(listener)), [store])
  const snapshot = useCallback(() => (store === null ? null : store.getState()), [store])
  return useSyncExternalStore(subscribe, snapshot)
}

export function useAgentUiDispatch(): (action: UiAction) => void {
  const store = useAgentUiStore()
  return useCallback((action: UiAction) => store?.dispatch(action), [store])
}
