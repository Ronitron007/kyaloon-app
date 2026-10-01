import { useEffect, useRef } from 'react'
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import type { ScrollViewInstance } from 'react-native'
import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../../lib/auth-context'
import type { AgentStep } from '../../lib/chat/agent-steps'
import type { ChatMessage, ToolUseContent, UserProfile } from '../../lib/chat-types'
import { ChatMarkdown } from './ChatMarkdown'
import { useChatContext } from './ChatProvider'
import {
  ConversationStartersCard,
  MultipleChoiceCard,
  ProductComparisonCard,
  ProductDetailCard,
  ProductRecommendationsCard,
  ProductRenderCard,
  ProfileFormCard,
  SafetyVerdictCard,
  SupplementSuggestionsCard,
} from './ToolCards'
import { colors } from './theme'
import { useState } from 'react'

function toolContent(message: ChatMessage): ToolUseContent | null {
  if (message.role !== 'tool_use' || typeof message.content === 'string' || !('tool_type' in message.content)) return null
  return message.content
}

function ChatTool({ message, pendingId, onSend }: { message: ChatMessage; pendingId: string | null; onSend: (text: string) => void }) {
  const { submitToolUse } = useChatContext()
  const content = toolContent(message)
  if (!content) return null
  if (content.tool_type === 'user_profile_form_submission' || content.tool_type === 'multiple_choice_answers') return null
  if (content.tool_type === 'multiple_choice_questions' && content.tool_use_id === pendingId && !content.submitted) return null
  switch (content.tool_type) {
    case 'product_render':
      return <ProductRenderCard content={content} />
    case 'product_recommendations':
      return <ProductRecommendationsCard content={content} />
    case 'product_detail_inline':
      return <ProductDetailCard content={content} />
    case 'product_comparison_inline':
      return <ProductComparisonCard products={content.products} verdict={content.verdict} />
    case 'supplement_suggestions':
      return <SupplementSuggestionsCard content={content} />
    case 'multiple_choice_questions':
      return <MultipleChoiceCard content={content} />
    case 'safety_verdict':
      return <SafetyVerdictCard content={content} />
    case 'conversation_starters':
      return <ConversationStartersCard content={content} onPick={onSend} />
    case 'user_profile_form':
      return (
        <ProfileFormCard
          content={content}
          onSubmit={(profile: UserProfile) => {
            void submitToolUse({ tool_type: 'user_profile_form_submission', data: profile })
          }}
        />
      )
    default:
      return <Text style={{ color: colors.faint }}>Unsupported content type.</Text>
  }
}

function stepsFrom(messages: ChatMessage[]): AgentStep[] {
  return messages.flatMap(message => {
    if (message.role !== 'agent_steps' || typeof message.content === 'string' || !('steps' in message.content)) return []
    return message.content.steps
  })
}

export function ChatScreen() {
  const insets = useSafeAreaInsets()
  const { user, loading, signOut } = useAuth()
  const {
    activeEntry,
    conversations,
    isInitialized,
    isGuest,
    isHistoryOpen,
    toggleHistory,
    sendMessage,
    submitMcqAnswers,
    switchConversation,
    createConversation,
    endActiveChat,
    preserveChatReturnAfterSignIn,
  } = useChatContext()
  const [draft, setDraft] = useState('')
  const scroller = useRef<ScrollViewInstance>(null)
  const pinned = useRef(true)
  const messages = activeEntry.messages
  const pending = messages.find(message => {
    const content = toolContent(message)
    return content?.tool_type === 'multiple_choice_questions'
      && content.tool_use_id === activeEntry.pendingToolUseId
      && !content.submitted
  })
  const pendingContent = pending ? toolContent(pending) : null
  const composerDisabled = !isInitialized || loading || activeEntry.isStreaming || activeEntry.chatEnded || Boolean(activeEntry.pendingToolUseId)
  const lastUserFailed = [...messages].reverse().find(message => message.role === 'user')?.status === 'error'
  const lastMessage = messages[messages.length - 1]
  const awaitingResponse = activeEntry.isStreaming && (() => {
    if (!lastMessage) return true
    if (lastMessage.status === 'error') return false
    if (lastMessage.role === 'user') return true
    if (lastMessage.role === 'tool_use' && typeof lastMessage.content !== 'string' && 'tool_type' in lastMessage.content) {
      const toolType = lastMessage.content.tool_type
      return toolType === 'multiple_choice_answers' || toolType === 'user_profile_form_submission'
    }
    return false
  })()
  const pendingTurnId = lastMessage?.turn_id
  const pendingSteps = pendingTurnId ? activeEntry.agentSteps[pendingTurnId] ?? [] : []

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      if (pinned.current) scroller.current?.scrollToEnd({ animated: true })
    })
    return () => sub.remove()
  }, [])

  const submit = () => {
    const text = draft.trim()
    if (!text || composerDisabled) return
    setDraft('')
    void sendMessage(text)
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.cream, paddingTop: insets.top }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={insets.top}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 }}>
        <Text style={{ fontSize: 22, fontWeight: '600', color: colors.brand }}>Kyaloon</Text>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Pressable onPress={createConversation}><Text style={{ color: colors.brand }}>New</Text></Pressable>
          {user ? <Pressable onPress={toggleHistory}><Text style={{ color: colors.brand }}>History</Text></Pressable> : null}
          {user ? (
            <Pressable onPress={() => { void signOut() }}><Text style={{ color: colors.muted }}>Sign out</Text></Pressable>
          ) : (
            <Pressable onPress={() => { preserveChatReturnAfterSignIn(); router.push('/sign-in') }}>
              <Text style={{ color: colors.brand, fontWeight: '700' }}>Sign in</Text>
            </Pressable>
          )}
        </View>
      </View>

      {isGuest ? (
        <Pressable onPress={() => { preserveChatReturnAfterSignIn(); router.push('/sign-in') }} style={{ marginHorizontal: 16, marginBottom: 8, padding: 10, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
          <Text style={{ color: colors.muted }}>Sign in to save this conversation</Text>
        </Pressable>
      ) : null}

      {isHistoryOpen && user ? (
        <View style={{ marginHorizontal: 16, marginBottom: 8, padding: 12, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, gap: 8 }}>
          {conversations.length === 0 ? <Text style={{ color: colors.faint }}>No saved conversations yet.</Text> : conversations.map(conversation => (
            <Pressable key={conversation.chat_id} onPress={() => { void switchConversation(conversation.chat_id) }}>
              <Text style={{ color: colors.ink }}>{conversation.title || 'Untitled chat'}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {!isInitialized || loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.brand} />
        </View>
      ) : (
        <ScrollView
          ref={scroller}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 24, flexGrow: 1 }}
          onScroll={event => {
            const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent
            pinned.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 80
          }}
          scrollEventThrottle={16}
          onContentSizeChange={() => {
            if (pinned.current) scroller.current?.scrollToEnd({ animated: true })
          }}
        >
          {activeEntry.loadError ? (
            <Text style={{ color: colors.danger }}>
              {activeEntry.loadError === 'forbidden' ? 'You don’t have access to this conversation.' : 'This conversation could not be found.'}
            </Text>
          ) : null}
          {messages.length === 0 && !activeEntry.isStreaming && !activeEntry.loadError ? (
            <View style={{ flex: 1, justifyContent: 'center', paddingVertical: 48 }}>
              <Text style={{ fontSize: 28, color: colors.ink }}>What can we help with?</Text>
            </View>
          ) : null}
          {messages.map((message, index) => {
            if (message.role === 'user' && typeof message.content === 'string') {
              return (
                <View key={message.id ?? index} style={{ alignSelf: 'flex-end', maxWidth: '82%', marginBottom: 12, backgroundColor: colors.card, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.line }}>
                  <Text style={{ color: colors.ink }}>{message.content}</Text>
                  {message.status === 'error' ? <Text style={{ color: colors.danger, marginTop: 4 }}>Failed to send</Text> : null}
                </View>
              )
            }
            if (message.role === 'user') return null
            const next = messages[index + 1]
            const group = [message]
            let cursor = index + 1
            while (cursor < messages.length && messages[cursor].role !== 'user' && messages[cursor].turn_id === message.turn_id) {
              group.push(messages[cursor])
              cursor++
            }
            if (index > 0 && messages[index - 1].role !== 'user' && messages[index - 1].turn_id === message.turn_id) return null
            const steps = stepsFrom(group)
            const liveSteps = message.turn_id ? activeEntry.agentSteps[message.turn_id] ?? [] : []
            const shownSteps = steps.length > 0 ? steps : liveSteps
            return (
              <View key={message.id ?? index} style={{ marginBottom: 16, gap: 6 }}>
                <Text style={{ fontSize: 11, letterSpacing: 1, color: colors.brand }}>KYALOON</Text>
                {shownSteps.length > 0 ? (
                  <View style={{ gap: 2 }}>
                    {shownSteps.map(step => (
                      <Text key={step.tool_use_id} style={{ color: colors.faint }}>{step.label} · {step.status}</Text>
                    ))}
                  </View>
                ) : null}
                {group.map((part, partIndex) => {
                  if (typeof part.content === 'string' && part.role === 'assistant') {
                    if (part.kind === 'reasoning') return null
                    return <ChatMarkdown key={part.id ?? partIndex} content={part.content} />
                  }
                  return <ChatTool key={part.id ?? partIndex} message={part} pendingId={activeEntry.pendingToolUseId} onSend={text => { void sendMessage(text) }} />
                })}
                {next ? null : null}
              </View>
            )
          })}
          {awaitingResponse ? (
            <View style={{ marginBottom: 16, gap: 6 }}>
              <Text style={{ fontSize: 11, letterSpacing: 1, color: colors.brand }}>KYALOON</Text>
              {pendingSteps.map(step => (
                <Text key={step.tool_use_id} style={{ color: colors.faint }}>{step.label} · {step.status}</Text>
              ))}
              {pendingSteps.length === 0 ? <Text style={{ color: colors.faint }}>Thinking…</Text> : <ActivityIndicator color={colors.brand} />}
            </View>
          ) : null}
          {lastUserFailed ? (
            <Text style={{ color: colors.danger }}>Couldn't reach the advisor. Check your connection and try again.</Text>
          ) : null}
        </ScrollView>
      )}

      {pendingContent && pendingContent.tool_type === 'multiple_choice_questions' ? (
        <View style={{ paddingHorizontal: 16 }}>
          <MultipleChoiceCard
            content={pendingContent}
            onSubmit={answers => { void submitMcqAnswers(pendingContent.tool_use_id, answers) }}
          />
        </View>
      ) : null}

      {activeEntry.chatEnded ? (
        <Pressable onPress={createConversation} style={{ margin: 16, padding: 14, alignItems: 'center' }}>
          <Text style={{ color: colors.brand, fontWeight: '700' }}>Start a new chat</Text>
        </Pressable>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8, padding: 12, paddingBottom: insets.bottom + 12, alignItems: 'flex-end' }}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            editable={!composerDisabled}
            multiline
            placeholder="Ask anything"
            placeholderTextColor={colors.faint}
            style={{ flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1, borderColor: colors.line, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: colors.card, color: colors.ink }}
          />
          <Pressable onPress={submit} disabled={composerDisabled || draft.trim().length === 0} style={{ backgroundColor: colors.brand, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, opacity: composerDisabled || draft.trim().length === 0 ? 0.4 : 1 }}>
            <Text style={{ color: '#fff', fontWeight: '700' }}>Send</Text>
          </Pressable>
          {messages.length > 0 && !activeEntry.isStreaming ? (
            <Pressable onPress={endActiveChat} style={{ paddingVertical: 12 }}>
              <Text style={{ color: colors.faint }}>End</Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </KeyboardAvoidingView>
  )
}
