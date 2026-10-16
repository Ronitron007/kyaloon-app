import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactElement, type ReactNode } from 'react'
import { router } from 'expo-router'
import * as SecureStore from 'expo-secure-store'
import { AgentBrowserModule } from '../../../modules/agent-browser'
import { useChatContext } from '../chat/ChatProvider'
import { AgentAskSurface } from './AgentAskSurface'
import type { AgentUiState, UiAction } from './agent-ui-model'
import { agentUiFor, type AgentUiStore } from './agent-ui-store'
import { consentStoreOf } from './consent-notice'

const AgentUiContext = createContext<AgentUiStore | null>(null)

export function AgentUiProvider({ store, children }: { readonly store: AgentUiStore | null; readonly children: ReactNode }): ReactElement {
  return (
    <AgentUiContext.Provider value={store}>
      {children}
      <AskSurfaceHost />
    </AgentUiContext.Provider>
  )
}

function AskSurfaceHost(): ReactElement | null {
  const state = useAgentUiState()
  const dispatch = useAgentUiDispatch()
  return state === null ? null : <AgentAskSurface state={state} dispatch={dispatch} />
}

function openRun(chatId: string): void {
  router.push({ pathname: '/task/[id]', params: { id: chatId } })
}

export function ChatAgentUi({ children }: { readonly children: ReactNode }): ReactElement {
  const { agent, chats, activeChatId } = useChatContext()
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
  return <AgentUiProvider store={store}>{children}</AgentUiProvider>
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
