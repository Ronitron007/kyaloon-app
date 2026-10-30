import { Text, View } from 'react-native'
import { Button } from 'heroui-native'
import { useCSSVariable } from 'uniwind'
import { cssColor } from '../../lib/css-color'
import { GlassSurface } from '../glass/GlassSurface'
import { HistoryIcon, NewChatIcon } from '../icons/ChatIcons'

export interface ChatHeaderProps {
  title: string | null
  showNewChat: boolean
  onNewChat: () => void
  onOpenHistory: () => void
}

const PILL_SURFACE_STYLE = { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2 } as const

export function ChatHeader({ title, showNewChat, onNewChat, onOpenHistory }: ChatHeaderProps) {
  const [foreground] = useCSSVariable(['--color-foreground']).map(cssColor)

  return (
    <View className="h-14 justify-center px-3">
      <View className="absolute inset-x-0 items-center px-28">
        <Text numberOfLines={1} className={title ? 'text-[17px] font-semibold text-foreground' : 'text-[19px] font-semibold text-accent'}>
          {title ?? 'Kyaloon'}
        </Text>
      </View>

      <View className="flex-row items-center justify-end">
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
