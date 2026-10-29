import { memo, useEffect, useState, type ReactElement } from 'react'
import { View, useWindowDimensions } from 'react-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AgentBrowserView } from '../../../modules/agent-browser'
import { loadUserDataStore, mountedDataStoreId, type LoadedDataStore } from '../../agent/browser/dataStore'
import { logger } from '../../lib/logger'
import { useChatContext } from '../chat/ChatProvider'
import { backToChat } from './agent-routes'
import { layerProps } from './agent-ui-layer'
import { frameOf, pageRectOf, panelOpenOf, presentationOf, type Presentation } from './agent-ui-model'
import { AgentDock } from './AgentDock'
import { useAgentUiState, useAgentUiStore } from './AgentUiProvider'

const HIDDEN: Presentation = { kind: 'hidden' }

function useUserDataStoreId(userId: string | null): string | null {
  const [loaded, setLoaded] = useState<LoadedDataStore | null>(null)

  useEffect(() => {
    if (userId === null) return
    let cancelled = false
    loadUserDataStore(SecureStore, userId, () => Crypto.randomUUID()).then(
      (store) => {
        if (cancelled) return
        if (store === null) logger.info('agent_browser_host.data_store_refused', { reason: 'unsafe_user_id' })
        setLoaded(store)
      },
      (error: unknown) => logger.info('agent_browser_host.data_store_failed', { error: error instanceof Error ? error.name : typeof error }),
    )
    return () => {
      cancelled = true
    }
  }, [userId])

  return mountedDataStoreId(loaded, userId)
}

interface AgentBrowserLayerProps {
  readonly userId: string | null
  readonly onBack: () => void
}

export const AgentBrowserLayer = memo(function AgentBrowserLayer({ userId, onBack }: AgentBrowserLayerProps): ReactElement {
  const state = useAgentUiState()
  const store = useAgentUiStore()
  const dataStoreId = useUserDataStoreId(userId)
  const screen = useWindowDimensions()
  const insets = useSafeAreaInsets()

  useEffect(() => {
    if (dataStoreId !== null) store?.viewMounted()
  }, [store, dataStoreId])

  const frame = frameOf(state === null ? HIDDEN : presentationOf(state), screen)
  const props = layerProps(frame, pageRectOf(screen, insets), state !== null && panelOpenOf(state))
  return (
    <View {...props.root}>
      {dataStoreId === null ? null : (
        <View {...props.clip} className={frame.full ? 'bg-background' : undefined}>
          <AgentBrowserView key={dataStoreId} dataStoreId={dataStoreId} style={props.page.style} />
        </View>
      )}
      <AgentDock onBack={onBack} />
    </View>
  )
})

export function ChatBrowserLayer(): ReactElement {
  const { agent } = useChatContext()
  return <AgentBrowserLayer userId={agent?.userId ?? null} onBack={backToChat} />
}
