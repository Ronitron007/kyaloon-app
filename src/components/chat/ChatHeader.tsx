import { Text, View } from 'react-native'
import { Button, Menu } from 'heroui-native'
import { useCSSVariable } from 'uniwind'
import { cssColor } from '../../lib/css-color'
import { HistoryIcon, MoreIcon, NewChatIcon } from '../icons/ChatIcons'

export interface ChatHeaderProps {
  /** The title of the open chat. Null shows "Kyaloon". */
  title: string | null
  /** Spec chat shell R4: the New chat button shows only for a dirty chat. */
  showNewChat: boolean
  /** Spec chat shell R6: the "…" menu shows only when End chat is possible. */
  canEndChat: boolean
  onNewChat: () => void
  onOpenHistory: () => void
  onEndChat: () => void
}

/** The top bar of the chat screen (spec chat shell R1 to R6). The history drawer opens from the right. */
export function ChatHeader({ title, showNewChat, canEndChat, onNewChat, onOpenHistory, onEndChat }: ChatHeaderProps) {
  const [foreground] = useCSSVariable(['--color-foreground']).map(cssColor)

  return (
    <View className="h-14 justify-center px-3">
      {/* First in the tree, so the buttons on top of it get the taps. */}
      <View className="absolute inset-x-0 items-center px-28">
        <Text numberOfLines={1} className={title ? 'text-[17px] font-semibold text-foreground' : 'text-[19px] font-semibold text-accent'}>
          {title ?? 'Kyaloon'}
        </Text>
      </View>

      <View className="flex-row items-center justify-between">
        <View className="size-11">
          {canEndChat ? (
            <Menu>
              <Menu.Trigger asChild>
                <Button variant="outline" isIconOnly className="size-11 rounded-full bg-surface" accessibilityLabel="Chat actions">
                  <MoreIcon color={foreground} size={22} />
                </Button>
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Overlay />
                <Menu.Content presentation="popover" placement="bottom" align="start" width={200}>
                  <Menu.Item onPress={onEndChat}>
                    <Menu.ItemTitle>End chat</Menu.ItemTitle>
                  </Menu.Item>
                </Menu.Content>
              </Menu.Portal>
            </Menu>
          ) : null}
        </View>

        <View className="h-11 flex-row items-center rounded-full border border-border bg-surface px-0.5">
          {showNewChat ? (
            <Button variant="ghost" isIconOnly className="size-10 rounded-full" accessibilityLabel="New chat" onPress={onNewChat}>
              <NewChatIcon color={foreground} size={22} />
            </Button>
          ) : null}
          <Button variant="ghost" isIconOnly className="size-10 rounded-full" accessibilityLabel="Chat history" onPress={onOpenHistory}>
            <HistoryIcon color={foreground} size={22} />
          </Button>
        </View>
      </View>
    </View>
  )
}
