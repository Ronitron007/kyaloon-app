import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { Text, View } from 'react-native'
import { Button } from 'heroui-native'
import { NO_RETURN_SWAP, returnActionOf, returnSlotOf, returnViewOf, swapOf, type ReturnSwap } from './agent-ui-dock'
import { returnOf, type AgentUiState } from './agent-ui-model'
import { pressHandlers } from './agent-ui-trace'
import { wakeIn } from './agent-ui-view'
import { DockMarkFace } from './AgentDock'
import { useAgentUiDispatch, useAgentUiSelector } from './AgentUiProvider'
import { sameData } from './same-data'

const INLINE_BAR = 'flex-row flex-wrap items-center gap-3 rounded-lg border-2 border-foreground bg-surface px-3 py-3'

const STACKED_BAR = 'gap-3 rounded-lg border-2 border-foreground bg-surface px-3 py-3'

export function PageReturnBar({ activeChatId }: { readonly activeChatId: string | null }): ReactElement | null {
  const select = useCallback((state: AgentUiState) => returnOf(state, activeChatId), [activeChatId])
  const target = useAgentUiSelector(select, sameData)
  const dispatch = useAgentUiDispatch()
  const [kept, setKept] = useState<ReturnSwap>(NO_RETURN_SWAP)
  const [tick, setTick] = useState(0)
  const now = Date.now()
  const swap = swapOf(kept, returnSlotOf(target), now)
  if (swap !== kept) setKept(swap)
  const wake = wakeIn(swap.settleAt, now)
  useEffect(() => {
    if (wake === null) return
    const timer = setTimeout(() => setTick((value) => value + 1), wake)
    return () => clearTimeout(timer)
  }, [wake, tick])
  if (target === null) return null
  const view = returnViewOf(target, swap, now)
  return (
    <View className="px-4 pb-3">
      <View>
        <View className="absolute -bottom-[3px] -right-[3px] left-[3px] top-[3px] rounded-lg bg-foreground" />
        <View className={view.buttons.length > 1 ? STACKED_BAR : INLINE_BAR}>
          <View className="shrink grow flex-row items-center gap-3">
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="size-9">
              <DockMarkFace mark={view.mark} small />
            </View>
            <View className="shrink grow gap-0.5">
              <Text className="text-base font-semibold text-foreground">{view.line}</Text>
              {view.sub === null ? null : <Text className="text-sm text-muted">{view.sub}</Text>}
            </View>
          </View>
          <View key={view.slot} className="flex-row flex-wrap justify-end gap-2">
            {view.buttons.map((button) => (
              <Button key={button.action.kind} variant={button.tone} isDisabled={button.disabled} {...pressHandlers('bar', view.slot, button.action.kind, () => dispatch(returnActionOf(button.action)))}>
                <Button.Label>{button.label}</Button.Label>
              </Button>
            ))}
          </View>
        </View>
      </View>
    </View>
  )
}
