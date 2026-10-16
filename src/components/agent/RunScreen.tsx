import { useCallback, useMemo, type ReactElement } from 'react'
import { ScrollView, Text, View, useWindowDimensions, type ViewProps } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useFocusEffect } from 'expo-router'
import { Button, Separator } from 'heroui-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ACTION_STATUS_COPY, NOTICE_COPY, RUN_COPY, START_CARD_COPY, STATUS_COPY } from './agent-ui-copy'
import { STATUS_RULES, runViewOf, watchHeight, type AskNotice, type RunView } from './agent-ui-model'
import { backToChat } from './agent-routes'
import { useAgentUiDispatch, useAgentUiState } from './AgentUiProvider'

export function StepFeed({ chatId }: { readonly chatId: string }): ReactElement | null {
  const state = useAgentUiState()
  const feed = state === null ? [] : runViewOf(state, chatId).feed
  if (feed.length === 0) return null
  return (
    <View className="gap-2">
      {feed.map((line) => (
        <View key={line.toolUseId} className="flex-row justify-between gap-4">
          <Text className="shrink text-base text-foreground">{line.statusLine}</Text>
          {line.outcome === 'ok' ? (
            <Text accessibilityLabel={ACTION_STATUS_COPY.ok} className="text-base text-success">
              ✓
            </Text>
          ) : (
            <Text className="shrink text-right text-sm text-warning">{ACTION_STATUS_COPY[line.outcome]}</Text>
          )}
        </View>
      ))}
    </View>
  )
}

function RunStatus({ view, notice }: { readonly view: RunView | null; readonly notice: AskNotice | null }): ReactElement {
  if (view === null) return <Text className="text-base text-muted">{START_CARD_COPY.noAgent}</Text>
  if (view.agent !== 'running') return <Text className="text-base text-danger">{RUN_COPY.halted}</Text>
  if (view.task === null) return <Text className="text-base text-muted">{RUN_COPY.noTask}</Text>
  return (
    <View className="gap-1">
      <Text accessibilityRole="header" className="text-xl font-semibold text-foreground">
        {STATUS_COPY[view.task.status]}
      </Text>
      {view.nowLine === null ? null : <Text className="text-base text-muted">{view.nowLine}</Text>}
      {notice === null ? null : <Text className="text-base text-warning">{NOTICE_COPY[notice]}</Text>}
    </View>
  )
}

const WATCH_TAP_SLOP = 10

export function WatchTarget({ canTakeOver, style }: { readonly canTakeOver: boolean; readonly style: ViewProps['style'] }): ReactElement {
  const dispatch = useAgentUiDispatch()
  const tap = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .enabled(canTakeOver)
        .maxDistance(WATCH_TAP_SLOP)
        .onEnd((_event, success) => {
          if (success) dispatch({ type: 'free_take_over' })
        }),
    [canTakeOver, dispatch],
  )
  return (
    <GestureDetector gesture={tap}>
      <View collapsable={false} style={style} />
    </GestureDetector>
  )
}

export function RunScreen({ chatId }: { readonly chatId: string }): ReactElement {
  const state = useAgentUiState()
  const dispatch = useAgentUiDispatch()
  const screen = useWindowDimensions()
  const insets = useSafeAreaInsets()

  useFocusEffect(
    useCallback(() => {
      dispatch({ type: 'route_focused', chatId })
      return () => dispatch({ type: 'route_blurred', chatId })
    }, [dispatch, chatId]),
  )

  const view = state === null ? null : runViewOf(state, chatId)
  const watching = view !== null && view.task !== null && STATUS_RULES[view.task.status].watch
  const safeArea = { paddingTop: insets.top, paddingBottom: insets.bottom }
  const spacer = { height: watchHeight(screen, insets) }
  const takeOver = () => dispatch({ type: 'free_take_over' })
  return (
    <View className="flex-1 bg-background" style={safeArea}>
      {watching ? <WatchTarget canTakeOver={view.canTakeOver} style={spacer} /> : null}
      <ScrollView className="flex-1" contentContainerClassName="gap-3 px-5 py-4">
        <RunStatus view={view} notice={state?.freeNotice ?? null} />
        <Separator />
        <StepFeed chatId={chatId} />
      </ScrollView>
      <View className="flex-row gap-3 border-t border-separator px-5 py-3">
        <Button className="flex-1" variant="secondary" onPress={backToChat}>
          <Button.Label>{RUN_COPY.back}</Button.Label>
        </Button>
        {watching ? (
          <Button className="flex-1" isDisabled={!view.canTakeOver} onPress={takeOver}>
            <Button.Label>{RUN_COPY.takeOver}</Button.Label>
          </Button>
        ) : null}
      </View>
    </View>
  )
}
