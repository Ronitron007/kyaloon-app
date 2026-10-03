import { useEffect, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Button, Menu, PressableFeedback } from 'heroui-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useCSSVariable } from 'uniwind'
import { historyRows, type ChatDraft } from '../../lib/chat/chat-shell'
import type { ChatMetadata } from '../../lib/chat-types'
import { cssColor } from '../../lib/css-color'
import { DraftIcon, NewChatIcon, SettingsIcon } from '../icons/ChatIcons'

export interface HistoryDrawerProps {
  isOpen: boolean
  conversations: ChatMetadata[]
  activeChatId: string | null
  drafts: ReadonlyMap<string, ChatDraft>
  email: string | null
  onSelect: (chatId: string) => void
  onNewChat: () => void
  onSignOut: () => void
}

/** The content of the history drawer on the right side (spec chat shell R9 to R14). */
export function HistoryDrawer({ isOpen, conversations, activeChatId, drafts, email, onSelect, onNewChat, onSignOut }: HistoryDrawerProps) {
  const insets = useSafeAreaInsets()
  const [showAll, setShowAll] = useState(false)
  const [foreground, placeholder, accentForeground] = useCSSVariable([
    '--color-foreground',
    '--color-field-placeholder',
    '--color-accent-foreground',
  ]).map(cssColor)
  const { rows, hiddenCount } = historyRows(conversations, showAll)

  // Spec chat shell R10: the list goes back to the short list when the drawer closes.
  useEffect(() => {
    if (!isOpen) setShowAll(false)
  }, [isOpen])

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }}>
      <ScrollView className="flex-1" contentContainerClassName="px-3 pb-4">
        {conversations.length === 0 ? (
          <Text className="px-4 py-3 text-[17px] text-field-placeholder">No saved conversations yet.</Text>
        ) : null}
        {rows.map(conversation => {
          const isActive = conversation.chat_id === activeChatId
          const hasDraft = !isActive && drafts.has(conversation.chat_id)
          return (
            <PressableFeedback
              key={conversation.chat_id}
              className={isActive ? 'flex-row items-center gap-2 rounded-2xl bg-default px-4 py-3' : 'flex-row items-center gap-2 rounded-2xl px-4 py-3'}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              accessibilityHint={hasDraft ? 'Has an unsent draft' : undefined}
              onPress={() => onSelect(conversation.chat_id)}
            >
              <PressableFeedback.Highlight />
              <Text numberOfLines={1} className="flex-1 text-[17px] text-foreground">
                {conversation.title || 'Untitled chat'}
              </Text>
              {hasDraft ? <DraftIcon color={placeholder} size={18} /> : null}
            </PressableFeedback>
          )
        })}
        {hiddenCount > 0 ? (
          <PressableFeedback className="rounded-2xl px-4 py-3" accessibilityRole="button" onPress={() => setShowAll(true)}>
            <PressableFeedback.Highlight />
            <Text className="text-[17px] text-field-placeholder">See all…</Text>
          </PressableFeedback>
        ) : null}
      </ScrollView>

      {/* Mirrored from the reference for a drawer on the right: the gear at the inner edge, "Chat" at the outer edge. */}
      <View className="flex-row items-center justify-between px-4 pt-2">
        <Menu>
          <Menu.Trigger asChild>
            <Button variant="outline" isIconOnly className="size-12 rounded-full bg-surface" accessibilityLabel="Account">
              <SettingsIcon color={foreground} size={22} />
            </Button>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Overlay />
            <Menu.Content presentation="popover" placement="top" align="start" width={240}>
              {email ? <Menu.Label>{email}</Menu.Label> : null}
              <Menu.Item variant="danger" onPress={onSignOut}>
                <Menu.ItemTitle>Sign out</Menu.ItemTitle>
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu>

        <Button variant="primary" className="h-12 rounded-full px-5" onPress={onNewChat}>
          <NewChatIcon color={accentForeground} size={20} />
          <Button.Label>Chat</Button.Label>
        </Button>
      </View>
    </View>
  )
}
