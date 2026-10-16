import { memo, useEffect, useState, type ReactElement } from 'react'
import { Pressable, Text, View, useWindowDimensions } from 'react-native'
import { Button, Surface } from 'heroui-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { TaskState } from '../../agent/agent-contracts'
import { AgentBrowserView } from '../../../modules/agent-browser'
import { loadUserDataStore, mountedDataStoreId, type LoadedDataStore } from '../../agent/browser/dataStore'
import { useChatContext } from '../chat/ChatProvider'
import { CHOICE_LABEL, RUN_COPY } from './agent-ui-copy'
import { bannerSlotStyle, layerProps, rectStyle, watchPadOf } from './agent-ui-layer'
import { bannerOf, frameOf, layerOf, runViewOf, type Banner, type LayerInput, type UiAction } from './agent-ui-model'
import { bannerTextOf, choiceTone, freeActionOf } from './agent-ui-view'
import { useAgentUiDispatch, useAgentUiState, useAgentUiStore } from './AgentUiProvider'

const HIDDEN_LAYER: LayerInput = { presentation: { kind: 'hidden' }, resuming: false }
const BANNER_ESTIMATE = 160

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

interface TakeoverBannerProps {
  readonly banner: Banner
  readonly task: TaskState | null
  readonly dispatch: (action: UiAction) => void
  readonly onHeight: (height: number) => void
}

function TakeoverBanner({ banner, task, dispatch, onHeight }: TakeoverBannerProps): ReactElement {
  const text = bannerTextOf(banner, task)
  return (
    <Surface className="gap-2 rounded-none border-b border-separator px-4 py-3" onLayout={(event) => onHeight(event.nativeEvent.layout.height)}>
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
            <Button.Label>{freeActionOf(banner)}</Button.Label>
          </Button>
        ) : (
          banner.choices.map((choice) => (
            <Button
              key={choice}
              size="sm"
              variant={choiceTone(banner.choices, choice)}
              isDisabled={!banner.enabled.includes(choice)}
              onPress={() => dispatch({ type: 'choose', key: banner.ask.key, choice })}
            >
              <Button.Label>{CHOICE_LABEL[choice]}</Button.Label>
            </Button>
          ))
        )}
      </View>
    </Surface>
  )
}

export const AgentBrowserLayer = memo(function AgentBrowserLayer({ userId }: { readonly userId: string | null }): ReactElement | null {
  const state = useAgentUiState()
  const store = useAgentUiStore()
  const dispatch = useAgentUiDispatch()
  const dataStoreId = useUserDataStoreId(userId)
  const screen = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [bannerHeight, setBannerHeight] = useState(BANNER_ESTIMATE)

  useEffect(() => {
    if (dataStoreId !== null) store?.viewMounted()
  }, [store, dataStoreId])

  if (dataStoreId === null) return null
  const layer = state === null ? HIDDEN_LAYER : layerOf(state)
  const frame = frameOf(layer, screen, insets, bannerHeight)
  const props = layerProps(frame)
  const pad = watchPadOf(layer, frame)
  const canTakeOver = state !== null && layer.presentation.kind === 'watch' && runViewOf(state, layer.presentation.chatId).canTakeOver
  const banner = state === null ? null : bannerOf(state)
  const task = state === null || banner?.kind !== 'ask' ? null : (state.chats.get(banner.ask.chatId)?.task ?? null)
  return (
    <View {...props.root}>
      <View {...props.clip} className={frame.banner ? 'bg-background' : undefined}>
        <AgentBrowserView key={dataStoreId} dataStoreId={dataStoreId} style={props.page.style} />
      </View>
      {pad === null ? null : (
        <View style={rectStyle(pad)}>
          <Pressable
            className="flex-1"
            accessibilityRole="button"
            accessibilityLabel={RUN_COPY.takeOver}
            accessibilityState={{ disabled: !canTakeOver }}
            disabled={!canTakeOver}
            onPress={() => dispatch({ type: 'free_take_over' })}
          />
        </View>
      )}
      {banner === null ? null : (
        <View pointerEvents="box-none" style={bannerSlotStyle(insets.top)}>
          <TakeoverBanner banner={banner} task={task} dispatch={dispatch} onHeight={setBannerHeight} />
        </View>
      )}
    </View>
  )
})

export function ChatBrowserLayer(): ReactElement {
  const { agent } = useChatContext()
  return <AgentBrowserLayer userId={agent?.userId ?? null} />
}
