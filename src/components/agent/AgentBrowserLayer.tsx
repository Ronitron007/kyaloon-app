import { useEffect, useState, type ReactElement } from 'react'
import { Text, View, useWindowDimensions, type ViewProps } from 'react-native'
import { Button, Surface } from 'heroui-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AgentBrowserView } from '../../../modules/agent-browser'
import { loadUserDataStore, mountedDataStoreId, type LoadedDataStore } from '../../agent/browser/dataStore'
import { useChatContext } from '../chat/ChatProvider'
import { CHOICE_LABEL, RESUME_AGENT } from './agent-ui-copy'
import { bannerOf, frameOf, layerOf, type LayerFrame, type LayerInput } from './agent-ui-model'
import { bannerTextOf, choiceTone } from './agent-ui-view'
import { useAgentUiDispatch, useAgentUiState, useAgentUiStore } from './AgentUiProvider'

const HIDDEN_LAYER: LayerInput = { presentation: { kind: 'hidden' }, resuming: false }
const BANNER_ESTIMATE = 160

export function layerStyle(frame: LayerFrame): ViewProps['style'] {
  return { position: 'absolute', left: frame.clip.x, top: frame.clip.y, width: frame.clip.width, height: frame.clip.height, opacity: frame.opacity, overflow: 'hidden' }
}

export function viewStyle(frame: LayerFrame): ViewProps['style'] {
  return { position: 'absolute', left: frame.view.x, top: frame.view.y, width: frame.view.width, height: frame.view.height }
}

function bannerSlotStyle(top: number): ViewProps['style'] {
  return { position: 'absolute', left: 0, right: 0, top }
}

function useUserDataStoreId(userId: string | null): string | null {
  const [loaded, setLoaded] = useState<LoadedDataStore | null>(null)

  useEffect(() => {
    if (userId === null) return
    let cancelled = false
    loadUserDataStore(SecureStore, userId, () => Crypto.randomUUID()).then(
      (store) => {
        if (cancelled) return
        if (store === null) console.info('agent_browser_host.data_store_refused', { reason: 'unsafe_user_id' })
        setLoaded(store)
      },
      (error: unknown) => console.info('agent_browser_host.data_store_failed', { error: error instanceof Error ? error.name : typeof error }),
    )
    return () => {
      cancelled = true
    }
  }, [userId])

  return mountedDataStoreId(loaded, userId)
}

export function TakeoverBanner({ onHeight }: { readonly onHeight?: (height: number) => void }): ReactElement | null {
  const state = useAgentUiState()
  const dispatch = useAgentUiDispatch()
  const banner = state === null ? null : bannerOf(state)
  if (state === null || banner === null) return null
  const task = banner.kind === 'ask' ? (state.chats.get(banner.ask.chatId)?.task ?? null) : null
  const text = bannerTextOf(banner, task)
  return (
    <Surface
      className="gap-2 rounded-none border-b border-separator px-4 py-3"
      onLayout={onHeight === undefined ? undefined : (event) => onHeight(event.nativeEvent.layout.height)}
    >
      {text.title === null ? null : <Text className="text-base font-semibold text-foreground">{text.title}</Text>}
      {text.lines.map((line) => (
        <Text key={line} className="text-base text-foreground">
          {line}
        </Text>
      ))}
      {text.notice === null ? null : <Text className="text-sm text-danger">{text.notice}</Text>}
      <View className="flex-row flex-wrap gap-2 pt-1">
        {banner.kind === 'free' ? (
          <Button size="sm" isDisabled={!banner.canResume} onPress={() => dispatch({ type: 'free_resume' })}>
            <Button.Label>{RESUME_AGENT}</Button.Label>
          </Button>
        ) : (
          banner.choices.map((choice) => (
            <Button key={choice} size="sm" variant={choiceTone(banner.choices, choice)} onPress={() => dispatch({ type: 'choose', key: banner.ask.key, choice })}>
              <Button.Label>{CHOICE_LABEL[choice]}</Button.Label>
            </Button>
          ))
        )}
      </View>
    </Surface>
  )
}

export function AgentBrowserLayer(): ReactElement | null {
  const { agent } = useChatContext()
  const state = useAgentUiState()
  const store = useAgentUiStore()
  const dataStoreId = useUserDataStoreId(agent?.userId ?? null)
  const screen = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [bannerHeight, setBannerHeight] = useState(BANNER_ESTIMATE)

  useEffect(() => {
    if (dataStoreId !== null) store?.viewMounted()
  }, [store, dataStoreId])

  if (dataStoreId === null) return null
  const frame = frameOf(state === null ? HIDDEN_LAYER : layerOf(state), screen, insets, bannerHeight)
  return (
    <View
      pointerEvents={frame.touches ? 'box-none' : 'none'}
      accessibilityElementsHidden={!frame.accessible}
      importantForAccessibility={frame.accessible ? 'auto' : 'no-hide-descendants'}
      className={frame.banner ? 'bg-background' : undefined}
      style={layerStyle(frame)}
    >
      <AgentBrowserView key={dataStoreId} dataStoreId={dataStoreId} style={viewStyle(frame)} />
      {frame.banner ? (
        <View style={bannerSlotStyle(insets.top)}>
          <TakeoverBanner onHeight={setBannerHeight} />
        </View>
      ) : null}
    </View>
  )
}
