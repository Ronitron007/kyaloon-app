import { useCallback, type ReactElement } from 'react'
import { Text, View } from 'react-native'
import { Button } from 'heroui-native'
import { RETURN_COPY } from './agent-ui-copy'
import { returnViewOf } from './agent-ui-dock'
import { returnOf, type AgentUiState } from './agent-ui-model'
import { DockMarkFace } from './AgentDock'
import { useAgentUiSelector } from './AgentUiProvider'
import { sameData } from './same-data'

interface PageReturnBarProps {
  readonly activeChatId: string | null
  readonly onOpen: (chatId: string) => void
}

export function PageReturnBar({ activeChatId, onOpen }: PageReturnBarProps): ReactElement | null {
  const select = useCallback((state: AgentUiState) => returnOf(state, activeChatId), [activeChatId])
  const target = useAgentUiSelector(select, sameData)
  if (target === null) return null
  const view = returnViewOf(target)
  return (
    <View className="px-4 pb-3">
      <View>
        <View className="absolute -bottom-[3px] -right-[3px] left-[3px] top-[3px] rounded-lg bg-foreground" />
        <Button variant="ghost" className="h-auto flex-wrap items-center justify-start gap-3 rounded-lg border-2 border-foreground bg-surface px-3 py-3" onPress={() => onOpen(target.chatId)}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="size-9">
            <DockMarkFace mark={view.mark} small />
          </View>
          <View className="shrink grow gap-0.5">
            <Text className="text-base font-semibold text-foreground">{view.line}</Text>
            {view.sub === null ? null : <Text className="text-sm text-muted">{view.sub}</Text>}
          </View>
          <Button.Label>{RETURN_COPY.open}</Button.Label>
        </Button>
      </View>
    </View>
  )
}
