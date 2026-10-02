import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Text, View } from 'react-native'
import { Button, useToast } from 'heroui-native'
import { EnrichedTextInput, type EnrichedTextInputInstance, type OnChangeMentionEvent } from 'react-native-enriched-html'
import { useCSSVariable } from 'uniwind'
import { fetchAutocomplete } from '../../../lib/catalog-api'
import type { MentionData, SendMessageOpts } from '../../../lib/chat-types'
import { cssColor } from '../../../lib/css-color'
import { canStartMention, checkDraft, counterLabel } from '../../../lib/mentions/draft'
import { TOO_MANY_MENTIONS } from '../../../lib/mentions/rules'
import { createMentionSearch, type MentionSearchState } from '../../../lib/mentions/search'
import { MentionPickList } from './MentionPickList'

// About 5 lines of 16 pt text (spec 04b R2).
const FIELD_MAX_HEIGHT = 120

export interface ChatComposerProps {
  disabled: boolean
  placeholder: string
  onSend: (text: string, opts: SendMessageOpts) => void
  /** Shown after the Send button, for example the End button. */
  trailing?: ReactNode
}

export function ChatComposer({ disabled, placeholder, onSend, trailing }: ChatComposerProps) {
  const ref = useRef<EnrichedTextInputInstance>(null)
  const mentionAllowed = useRef(true)
  const { toast } = useToast()
  const [text, setText] = useState('')
  const [search, setSearch] = useState<MentionSearchState>({ status: 'idle' })
  const searcher = useMemo(() => createMentionSearch({ fetch: fetchAutocomplete, onState: setSearch }), [])
  useEffect(() => () => searcher.cancel(), [searcher])
  const [placeholderColor, foreground, surface, border, accent, mention] = useCSSVariable([
    '--color-field-placeholder',
    '--color-foreground',
    '--color-surface',
    '--color-border',
    '--color-accent',
    '--color-mention',
  ]).map(cssColor)
  const counter = counterLabel(text.length)

  const pick = (item: MentionData) => {
    ref.current?.setMention('@', `@${item.label}`, { 'data-id': item.id, 'data-type': item.type })
    searcher.cancel()
  }

  const send = async () => {
    const html = (await ref.current?.getHTML()) ?? ''
    const check = checkDraft(text, html)
    if (check.kind === 'empty') return
    if (check.kind === 'too_long') {
      toast.show({ label: check.message, variant: 'danger' })
      return
    }
    const commit = () => {
      searcher.cancel()
      onSend(check.text, { mentions: check.mentions })
      ref.current?.setValue('')
      setText('')
    }
    if (check.kind === 'send') {
      commit()
      return
    }
    Alert.alert(check.title, check.body, [
      { text: 'Edit', style: 'cancel', isPreferred: true },
      { text: 'Send anyway', onPress: commit },
    ])
  }

  return (
    <View>
      <MentionPickList state={search} onPick={pick} />
      <View className="flex-row gap-2 px-3 pt-3 items-end">
        <EnrichedTextInput
          ref={ref}
          editable={!disabled}
          placeholder={placeholder}
          placeholderTextColor={placeholderColor}
          mentionIndicators={['@']}
          autoCorrect
          spellCheck
          submitBehavior="newline"
          scrollEnabled
          htmlStyle={{ mention: { '@': { color: accent, backgroundColor: mention } } }}
          onChangeText={event => setText(event.nativeEvent.value)}
          onStartMention={() => {
            mentionAllowed.current = true
            searcher.query('')
            void ref.current?.getHTML().then(html => {
              if (canStartMention(html)) return
              mentionAllowed.current = false
              searcher.cancel()
              toast.show({ label: TOO_MANY_MENTIONS })
            })
          }}
          onChangeMention={(event: OnChangeMentionEvent) => {
            if (mentionAllowed.current) searcher.query(event.text)
          }}
          onEndMention={() => searcher.cancel()}
          style={{
            flex: 1,
            minHeight: 44,
            maxHeight: FIELD_MAX_HEIGHT,
            fontSize: 16,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: border,
            backgroundColor: surface,
            color: foreground,
          }}
        />
        <Button onPress={() => { void send() }} isDisabled={disabled || text.trim().length === 0}>
          <Button.Label>Send</Button.Label>
        </Button>
        {trailing}
      </View>
      {counter ? <Text className="px-4 pt-1 text-xs text-field-placeholder">{counter}</Text> : null}
    </View>
  )
}
