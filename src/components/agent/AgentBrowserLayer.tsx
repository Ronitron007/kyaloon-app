import { memo, useEffect, useState, type ReactElement } from 'react'
import { Text, View, useWindowDimensions } from 'react-native'
import { Button, Surface } from 'heroui-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { TaskState } from '../../agent/agent-contracts'
import { AgentBrowserView } from '../../../modules/agent-browser'
import { loadUserDataStore, mountedDataStoreId, type LoadedDataStore } from '../../agent/browser/dataStore'
import { useChatContext } from '../chat/ChatProvider'
import { bannerSlotStyle, layerProps } from './agent-ui-layer'
import { bannerOf, frameOf, handBackOf, handBackWakeIn, presentationOf, type Banner, type HandBackView, type Presentation, type UiAction } from './agent-ui-model'
import { bannerTouch, pressHandlers } from './agent-ui-trace'
import { NO_BANNER, bannerSwapOf, bannerViewOf, bannerWakeIn, handBackLineOf, handBackTextOf, type BannerSwap } from './agent-ui-view'
import { useAgentUiDispatch, useAgentUiState, useAgentUiStore } from './AgentUiProvider'

const HIDDEN: Presentation = { kind: 'hidden' }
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
  readonly handBack: HandBackView | null
  readonly task: TaskState | null
  readonly dispatch: (action: UiAction) => void
  readonly onHeight: (height: number) => void
}

function earliest(a: number | null, b: number | null): number | null {
  if (a === null) return b
  return b === null ? a : Math.min(a, b)
}

function TakeoverBanner({ banner, handBack, task, dispatch, onHeight }: TakeoverBannerProps): ReactElement {
  const [kept, setKept] = useState<BannerSwap>(NO_BANNER)
  const [, setTick] = useState(0)
  const now = Date.now()
  const swap = bannerSwapOf(kept, banner, now)
  if (swap !== kept) setKept(swap)
  const wake = earliest(bannerWakeIn(swap, now), handBackWakeIn(handBack, now))
  useEffect(() => {
    if (wake === null) return
    const timer = setTimeout(() => setTick((tick) => tick + 1), wake)
    return () => clearTimeout(timer)
  }, [wake])
  const view = bannerViewOf(banner, task, swap, now)
  const { text } = view
  const back = handBackTextOf(handBack, now)
  const backLine = handBackLineOf(handBack, now)
  return (
    <Surface className="gap-2 rounded-none border-b border-separator px-4 py-3" {...bannerTouch(view.key, view.live)} onLayout={(event) => onHeight(event.nativeEvent.layout.height)}>
      {text.title === null ? null : <Text className="text-base font-semibold text-foreground">{text.title}</Text>}
      {text.lines.map((line) => (
        <Text key={line} className="text-base text-foreground">
          {line}
        </Text>
      ))}
      {backLine === null ? null : (
        <Text className="h-6 text-base text-foreground" numberOfLines={1} adjustsFontSizeToFit>
          {backLine.text}
        </Text>
      )}
      {text.notice === null ? null : <Text className="text-sm text-danger">{text.notice}</Text>}
      <View key={view.key} className="flex-row flex-wrap gap-2 pt-1">
        {view.kind === 'free' ? (
          <Button size="sm" isDisabled={view.disabled} {...pressHandlers('banner', view.key, 'free_resume', () => dispatch({ type: 'free_resume' }))}>
            <Button.Label>{view.label}</Button.Label>
          </Button>
        ) : (
          <>
            {view.buttons.map((button) => (
              <Button key={button.choice} size="sm" variant={button.tone} isDisabled={button.disabled} {...pressHandlers('banner', view.key, button.choice, () => dispatch({ type: 'choose', key: view.key, choice: button.choice }))}>
                <Button.Label>{button.label}</Button.Label>
              </Button>
            ))}
            {back.keep === null ? null : (
              <Button size="sm" variant="secondary" isDisabled={!view.live} {...pressHandlers('banner', view.key, 'keep_control', () => dispatch({ type: 'keep_control', key: view.key }))}>
                <Button.Label>{back.keep}</Button.Label>
              </Button>
            )}
          </>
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
  const frame = frameOf(state === null ? HIDDEN : presentationOf(state), screen, insets, bannerHeight)
  const props = layerProps(frame)
  const banner = state === null ? null : bannerOf(state)
  const task = state === null || banner?.kind !== 'ask' ? null : (state.chats.get(banner.ask.chatId)?.task ?? null)
  const handBack = state === null || banner?.kind !== 'ask' ? null : handBackOf(state, banner.ask.key)
  return (
    <View {...props.root}>
      <View {...props.clip} className={frame.full ? 'bg-background' : undefined}>
        <AgentBrowserView key={dataStoreId} dataStoreId={dataStoreId} style={props.page.style} />
      </View>
      {banner === null ? null : (
        <View pointerEvents="box-none" style={bannerSlotStyle(insets.top)}>
          <TakeoverBanner banner={banner} handBack={handBack} task={task} dispatch={dispatch} onHeight={setBannerHeight} />
        </View>
      )}
    </View>
  )
})

export function ChatBrowserLayer(): ReactElement {
  const { agent } = useChatContext()
  return <AgentBrowserLayer userId={agent?.userId ?? null} />
}
