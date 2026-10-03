import { useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Redirect } from 'expo-router'
import { Button, ListGroup, Spinner } from 'heroui-native'
import {
  KeyboardChatScrollView,
  KeyboardController,
  KeyboardStickyView,
  type KeyboardChatScrollViewRef,
} from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../../lib/auth-context'
import type { AgentStep } from '../../lib/chat/agent-steps'
import type { ChatMessage, ToolUseContent, UserProfile } from '../../lib/chat-types'
import { ChatMarkdown } from './ChatMarkdown'
import { useChatContext } from './ChatProvider'
import { ChatComposer } from './composer/ChatComposer'
import { ProductSheet } from './ProductSheet'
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
import { UserMessageText } from './UserMessageText'

// Spec 04b R10: the gap between the composer and the keyboard.
const KEYBOARD_GAP = 8

function toolContent(message: ChatMessage): ToolUseContent | null {
  if (message.role !== 'tool_use' || typeof message.content === 'string' || !('tool_type' in message.content)) return null
  return message.content
}

const LOAD_ERROR_TEXT = {
  not_found: 'This conversation could not be found.',
  forbidden: 'You don’t have access to this conversation.',
  unavailable: 'This conversation could not load. Check your connection and try again.',
} as const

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
      return <Text className="text-field-placeholder">Unsupported content type.</Text>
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
    isHistoryOpen,
    toggleHistory,
    sendMessage,
    submitMcqAnswers,
    retryLastTurn,
    switchConversation,
    createConversation,
    endActiveChat,
  } = useChatContext()
  const [sheetProductId, setSheetProductId] = useState<string | null>(null)
  const scroller = useRef<KeyboardChatScrollViewRef>(null)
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

  if (!loading && !user) return <Redirect href="/sign-in" />

  // KeyboardController.dismiss() blurs the enriched field. Keyboard.dismiss() does not (spec 04b R11).
  const dismissKeyboard = () => { void KeyboardController.dismiss() }
  // The composer moves up by the keyboard height less this value, so the gap above the keyboard is KEYBOARD_GAP.
  const keyboardOffset = insets.bottom - KEYBOARD_GAP

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="text-[22px] font-semibold text-accent">Kyaloon</Text>
        <View className="flex-row gap-1">
          <Button variant="ghost" size="sm" onPress={createConversation}>
            <Button.Label>New</Button.Label>
          </Button>
          <Button variant="ghost" size="sm" onPress={toggleHistory}>
            <Button.Label>History</Button.Label>
          </Button>
          <Button variant="ghost" size="sm" onPress={() => { void signOut() }}>
            <Button.Label>Sign out</Button.Label>
          </Button>
        </View>
      </View>

      {isHistoryOpen ? (
        conversations.length === 0 ? (
          <View className="mx-4 mb-2 p-3 rounded-xl bg-surface border border-border">
            <Text className="text-field-placeholder">No saved conversations yet.</Text>
          </View>
        ) : (
          <ListGroup className="mx-4 mb-2">
            {conversations.map(conversation => (
              <ListGroup.Item key={conversation.chat_id} onPress={() => { void switchConversation(conversation.chat_id) }}>
                <ListGroup.ItemContent>
                  <ListGroup.ItemTitle>{conversation.title || 'Untitled chat'}</ListGroup.ItemTitle>
                </ListGroup.ItemContent>
              </ListGroup.Item>
            ))}
          </ListGroup>
        )
      ) : null}

      {!isInitialized || loading ? (
        <View className="flex-1 items-center justify-center">
          <Spinner />
        </View>
      ) : (
        <KeyboardChatScrollView
          ref={scroller}
          className="flex-1"
          contentContainerClassName="p-4 pb-6 grow"
          offset={keyboardOffset}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          onScroll={event => {
            const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent
            pinned.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 80
          }}
          scrollEventThrottle={16}
          onContentSizeChange={() => {
            if (pinned.current) scroller.current?.scrollToEnd({ animated: true })
          }}
        >
          <Pressable accessible={false} className="grow" onPress={dismissKeyboard}>
            {activeEntry.loadError ? (
              <Text className="text-danger">{LOAD_ERROR_TEXT[activeEntry.loadError]}</Text>
            ) : null}
            {messages.length === 0 && !activeEntry.isStreaming && !activeEntry.loadError ? (
              <View className="flex-1 justify-center py-12">
                <Text className="text-[28px] text-foreground">What can we help with?</Text>
              </View>
            ) : null}
            {messages.map((message, index) => {
              if (message.role === 'user' && typeof message.content === 'string') {
                return (
                  <View key={message.id ?? index} className="self-end max-w-[82%] mb-3 bg-surface rounded-2xl p-3 border border-border">
                    <UserMessageText text={message.content} mentions={message.mentions} onOpenProduct={setSheetProductId} />
                    {message.status === 'error' ? <Text className="text-danger mt-1">Failed to send</Text> : null}
                  </View>
                )
              }
              if (message.role === 'user') return null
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
                <View key={message.id ?? index} className="mb-4 gap-1.5">
                  <Text className="text-[11px] tracking-[1px] text-accent">KYALOON</Text>
                  {shownSteps.length > 0 ? (
                    <View className="gap-0.5">
                      {shownSteps.map(step => (
                        <Text key={step.tool_use_id} className="text-field-placeholder">{step.label} · {step.status}</Text>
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
                </View>
              )
            })}
            {awaitingResponse ? (
              <View className="mb-4 gap-1.5">
                <Text className="text-[11px] tracking-[1px] text-accent">KYALOON</Text>
                {pendingSteps.map(step => (
                  <Text key={step.tool_use_id} className="text-field-placeholder">{step.label} · {step.status}</Text>
                ))}
                {pendingSteps.length === 0 ? <Text className="text-field-placeholder">Thinking…</Text> : <Spinner />}
              </View>
            ) : null}
            {lastUserFailed ? (
              <View className="gap-2">
                <Text className="text-danger">Couldn't reach the advisor. Check your connection and try again.</Text>
                {activeEntry.retryTurn && !activeEntry.isStreaming ? (
                  <Button variant="secondary" size="sm" className="self-start" onPress={() => { void retryLastTurn() }}>
                    <Button.Label>Retry</Button.Label>
                  </Button>
                ) : null}
              </View>
            ) : null}
          </Pressable>
        </KeyboardChatScrollView>
      )}

      <KeyboardStickyView offset={{ closed: 0, opened: keyboardOffset }}>
        <View style={{ paddingBottom: insets.bottom }}>
          {pendingContent && pendingContent.tool_type === 'multiple_choice_questions' ? (
            <View className="px-4">
              <MultipleChoiceCard
                content={pendingContent}
                onSubmit={answers => { void submitMcqAnswers(pendingContent.tool_use_id, answers) }}
              />
            </View>
          ) : null}

          {activeEntry.chatEnded ? (
            <Button variant="ghost" className="m-4" onPress={createConversation}>
              <Button.Label>Start a new chat</Button.Label>
            </Button>
          ) : (
            <ChatComposer
              disabled={composerDisabled}
              placeholder="Ask anything"
              onSend={(text, opts) => { void sendMessage(text, opts) }}
              trailing={messages.length > 0 && !activeEntry.isStreaming ? (
                <Button variant="ghost" size="sm" onPress={endActiveChat}>
                  <Button.Label>End</Button.Label>
                </Button>
              ) : null}
            />
          )}
        </View>
      </KeyboardStickyView>

      <ProductSheet productId={sheetProductId} onClose={() => setSheetProductId(null)} />
    </View>
  )
}
