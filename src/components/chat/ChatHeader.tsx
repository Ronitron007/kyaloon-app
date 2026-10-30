import { Text, View } from 'react-native'
import { Button, Menu } from 'heroui-native'
import { useCSSVariable } from 'uniwind'
import { cssColor } from '../../lib/css-color'
import { GlassSurface } from '../glass/GlassSurface'
import { HistoryIcon, MoreIcon, NewChatIcon } from '../icons/ChatIcons'

export interface ChatHeaderProps {
  title: string | null
  showNewChat: boolean
  canEndChat: boolean
  onNewChat: () => void
  onOpenHistory: () => void
  onEndChat: () => void
}

const MENU_SURFACE_STYLE = { width: 44, height: 44 } as const
const PILL_SURFACE_STYLE = { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2 } as const

export function ChatHeader({ title, showNewChat, canEndChat, onNewChat, onOpenHistory, onEndChat }: ChatHeaderProps) {
  const [foreground] = useCSSVariable(['--color-foreground']).map(cssColor)

  return (
    <View className="h-14 justify-center px-3">
      <View className="absolute inset-x-0 items-center px-28">
        <Text numberOfLines={1} className={title ? 'text-[17px] font-semibold text-foreground' : 'text-[19px] font-semibold text-accent'}>
          {title ?? 'Kyaloon'}
        </Text>
      </View>

      <View className="flex-row items-center justify-between">
        <View className="size-11">
          {canEndChat ? (
            <GlassSurface radius={22} interactive style={MENU_SURFACE_STYLE}>
              <Menu>
                <Menu.Trigger asChild>
                  <Button variant="ghost" isIconOnly className="size-11 rounded-full" accessibilityLabel="Chat actions">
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
            </GlassSurface>
          ) : null}
        </View>

        <GlassSurface radius={22} interactive style={PILL_SURFACE_STYLE}>
          {showNewChat ? (
            <Button variant="ghost" isIconOnly className="size-10 rounded-full" hitSlop={2} accessibilityLabel="New chat" onPress={onNewChat}>
              <NewChatIcon color={foreground} size={22} />
            </Button>
          ) : null}
          <Button variant="ghost" isIconOnly className="size-10 rounded-full" hitSlop={2} accessibilityLabel="Chat history" onPress={onOpenHistory}>
            <HistoryIcon color={foreground} size={22} />
          </Button>
        </GlassSurface>
      </View>
    </View>
  )
}
