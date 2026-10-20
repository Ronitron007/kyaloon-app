import { useCallback, useMemo, type ReactElement } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useFocusEffect } from 'expo-router'
import { Button, Separator } from 'heroui-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { RUN_COPY, START_CARD_COPY, STATUS_COPY } from './agent-ui-copy'
import { runViewOf, watchTargetOf, type AgentUiState, type RunView } from './agent-ui-model'
import { watchTapOf } from './agent-ui-view'
import { backToChat } from './agent-routes'
import { FeedLines } from './AgentDock'
import { useAgentUiDispatch, useAgentUiSelector, useAgentUiState } from './AgentUiProvider'
import { sameData } from './same-data'

export function StepFeed({ chatId }: { readonly chatId: string }): ReactElement | null {
  const state = useAgentUiState()
  const feed = state === null ? [] : runViewOf(state, chatId).feed
  if (feed.length === 0) return null
  return <FeedLines lines={feed} />
}

export function WatchTarget({ enabled }: { readonly enabled: boolean }): ReactElement {
  const dispatch = useAgentUiDispatch()
  const tap = useMemo(() => watchTapOf(Gesture.Tap(), enabled, () => dispatch({ type: 'watch_tapped' })), [enabled, dispatch])
  return (
    <GestureDetector gesture={tap}>
      <View collapsable={false} accessible={false} className="absolute inset-0" />
    </GestureDetector>
  )
}

function RunStatus({ view }: { readonly view: RunView | null }): ReactElement {
  if (view === null) return <Text className="text-base text-muted">{START_CARD_COPY.noAgent}</Text>
  if (view.agent !== 'running') return <Text className="text-base text-danger">{RUN_COPY.halted}</Text>
  if (view.task === null) return <Text className="text-base text-muted">{RUN_COPY.noTask}</Text>
  return (
    <Text accessibilityRole="header" className="text-xl font-semibold text-foreground">
      {STATUS_COPY[view.task.status]}
    </Text>
  )
}

function RunEnd({ chatId }: { readonly chatId: string }): ReactElement {
  const state = useAgentUiState()
  const insets = useSafeAreaInsets()
  const safeArea = { paddingTop: insets.top, paddingBottom: insets.bottom }
  return (
    <View className="flex-1" style={safeArea}>
      <ScrollView className="flex-1" contentContainerClassName="gap-3 px-5 py-4">
        <RunStatus view={state === null ? null : runViewOf(state, chatId)} />
        <Separator />
        <StepFeed chatId={chatId} />
      </ScrollView>
      <View className="border-t border-separator px-5 py-3">
        <Button variant="secondary" onPress={backToChat}>
          <Button.Label>{RUN_COPY.back}</Button.Label>
        </Button>
      </View>
    </View>
  )
}

export function RunScreen({ chatId }: { readonly chatId: string }): ReactElement {
  const dispatch = useAgentUiDispatch()

  useFocusEffect(
    useCallback(() => {
      dispatch({ type: 'route_focused', chatId })
      return () => dispatch({ type: 'route_blurred', chatId })
    }, [dispatch, chatId]),
  )

  const select = useCallback((state: AgentUiState) => watchTargetOf(state, chatId), [chatId])
  const target = useAgentUiSelector(select, sameData)
  return <View className="flex-1 bg-background">{target?.shown ? <WatchTarget enabled={target.enabled} /> : <RunEnd chatId={chatId} />}</View>
}
