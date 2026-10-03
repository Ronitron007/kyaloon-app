import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { Button, useToast } from 'heroui-native'
import { EnrichedTextInput, type EnrichedTextInputInstance, type OnChangeMentionEvent } from 'react-native-enriched-html'
import { useCSSVariable } from 'uniwind'
import { fetchAutocomplete } from '../../../lib/catalog-api'
import type { ChatDraft } from '../../../lib/chat/chat-shell'
import type { MentionData, SendMessageOpts } from '../../../lib/chat-types'
import { cssColor } from '../../../lib/css-color'
import { canStartMention, checkDraft, counterLabel } from '../../../lib/mentions/draft'
import { TOO_MANY_MENTIONS } from '../../../lib/mentions/rules'
import { createMentionSearch, type MentionSearchState } from '../../../lib/mentions/search'
import { SendIcon } from '../../icons/ChatIcons'
import { MentionPickList } from './MentionPickList'

// About 5 lines of 16 pt text (spec 04b R2).
const FIELD_MAX_HEIGHT = 120

export interface ChatComposerProps {
  disabled: boolean
  placeholder: string
  onSend: (text: string, opts: SendMessageOpts) => void
  /** The draft key of the open chat (spec chat shell R19). */
  draftKey: string
  /** The open chat has ended. Its field clears, and it keeps no draft (spec chat shell R18). */
  ended: boolean
  loadDraft: (key: string) => ChatDraft | undefined
  saveDraft: (key: string, draft: ChatDraft | null) => void
}

export function ChatComposer({ disabled, placeholder, onSend, draftKey, ended, loadDraft, saveDraft }: ChatComposerProps) {
  const ref = useRef<EnrichedTextInputInstance>(null)
  const mentionAllowed = useRef(true)
  const { toast } = useToast()
  const [text, setText] = useState('')
  // The switch below reads the text after an await, so it needs the value of now, not of the last render.
  const textRef = useRef('')
  // Null until the first run, so a new composer loads the draft of the open chat.
  const shownKey = useRef<string | null>(null)
  const shownEnded = useRef(false)
  const switches = useRef<Promise<void>>(Promise.resolve())
  const [search, setSearch] = useState<MentionSearchState>({ status: 'idle' })
  const searcher = useMemo(() => createMentionSearch({ fetch: fetchAutocomplete, onState: setSearch }), [])
  useEffect(() => () => searcher.cancel(), [searcher])
  const [placeholderColor, foreground, accent, accentForeground, mention] = useCSSVariable([
    '--color-field-placeholder',
    '--color-foreground',
    '--color-accent',
    '--color-accent-foreground',
    '--color-mention',
  ]).map(cssColor)
  const counter = counterLabel(text.length)

  const showText = (value: string) => {
    textRef.current = value
    setText(value)
  }

  // Reads the field as a draft. If the HTML read fails, the plain text is the draft, without its mentions.
  const readField = async (): Promise<ChatDraft | null> => {
    const value = textRef.current
    if (!value.trim()) return null
    try {
      return { html: (await ref.current?.getHTML()) ?? value, text: value }
    } catch {
      return { html: value, text: value }
    }
  }

  // Spec chat shell R18 and R20: keep the draft of the chat the user leaves, and show the draft of the next chat.
  // The steps run one after another, so a fast second switch reads the field after the first one.
  useEffect(() => {
    switches.current = switches.current.then(async () => {
      const from = shownKey.current
      if (from !== draftKey) {
        shownKey.current = draftKey
        if (from !== null) saveDraft(from, shownEnded.current ? null : await readField())
        const incoming = loadDraft(draftKey)
        searcher.cancel()
        ref.current?.setValue(incoming?.html ?? '')
        showText(incoming?.text ?? '')
      }
      shownEnded.current = ended
      if (ended && textRef.current) {
        ref.current?.setValue('')
        showText('')
      }
    }).catch(() => {}) // A rejected step must not stop the later steps.
  }, [draftKey, ended, loadDraft, saveDraft, searcher])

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
      showText('')
      if (shownKey.current !== null) saveDraft(shownKey.current, null)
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
      {/* Spec chat shell R15: one round field, with the send button inside it on the right. */}
      <View className="mx-3 mt-2 flex-row items-end rounded-[26px] border border-border bg-surface p-1.5">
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
          onChangeText={event => showText(event.nativeEvent.value)}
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
            minHeight: 40,
            maxHeight: FIELD_MAX_HEIGHT,
            fontSize: 16,
            paddingHorizontal: 12,
            paddingVertical: 10,
            color: foreground,
          }}
        />
        <Button
          variant="primary"
          isIconOnly
          className="mb-0.5 size-9 rounded-full"
          accessibilityLabel="Send"
          onPress={() => { void send() }}
          isDisabled={disabled || text.trim().length === 0}
        >
          <SendIcon color={accentForeground} size={20} />
        </Button>
      </View>
      {counter ? <Text className="px-4 pt-1 text-xs text-field-placeholder">{counter}</Text> : null}
    </View>
  )
}
