import { Text } from 'react-native'
import { EnrichedText, type OnMentionPressEvent } from 'react-native-enriched-html'
import { useCSSVariable } from 'uniwind'
import type { MentionData } from '../../lib/chat-types'
import { cssColor } from '../../lib/css-color'
import { htmlForMentions } from '../../lib/mentions/html'

/** A sent user message. Mentions show in the field colors, and a product mention opens the sheet (spec 04b R15). */
export function UserMessageText({ text, mentions, onOpenProduct }: {
  text: string
  mentions: MentionData[] | undefined
  onOpenProduct: (id: string) => void
}) {
  const [foreground, accent, mention] = useCSSVariable(['--color-foreground', '--color-accent', '--color-mention']).map(cssColor)
  if (!mentions || mentions.length === 0) return <Text className="text-foreground">{text}</Text>
  return (
    <EnrichedText
      style={{ color: foreground, fontSize: 14 }}
      htmlStyle={{ mention: { '@': { color: accent, backgroundColor: mention } } }}
      onMentionPress={(event: OnMentionPressEvent) => {
        // The package gives the attributes without the data- prefix.
        const id = event.attributes.id
        if (event.attributes.type === 'product' && id) onOpenProduct(id)
      }}
    >
      {htmlForMentions(text, mentions)}
    </EnrichedText>
  )
}
