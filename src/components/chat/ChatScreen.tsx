import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Redirect } from 'expo-router'
import { Button, Spinner } from 'heroui-native'
import { Drawer } from 'react-native-drawer-layout'
import {
  KeyboardChatScrollView,
  KeyboardController,
  KeyboardStickyView,
  type KeyboardChatScrollViewRef,
} from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useCSSVariable } from 'uniwind'
import { useAuth } from '../../lib/auth-context'
import type { AgentStep } from '../../lib/chat/agent-steps'
import { canEndChat, chatTitle, draftKeyFor, isChatDirty } from '../../lib/chat/chat-shell'
import type { ChatMessage, ToolUseContent, UserProfile } from '../../lib/chat-types'
import { cssColor } from '../../lib/css-color'
import { COMPOSER_LOCK_COPY } from '../agent/agent-ui-copy'
import { composerLockOf, type AgentUiState } from '../agent/agent-ui-model'
import { agentUiCovers } from '../agent/agent-ui-view'
import { useAgentUiSelector } from '../agent/AgentUiProvider'
import { PageReturnBar } from '../agent/PageReturnBar'
import { StartCard } from '../agent/StartCard'
import { ChatHeader } from './ChatHeader'
import { ChatMarkdown } from './ChatMarkdown'
import { composerStateOf } from './composer-state'
import { useChatContext } from './ChatProvider'
import { ChatComposer } from './composer/ChatComposer'
import { HistoryDrawer } from './HistoryDrawer'
import { ProductSheet } from './ProductSheet'
import { ScrollToEndButton } from './ScrollToEndButton'
import { useStickToEnd } from './useStickToEnd'
import {
  AnswerCard,
  ConversationStartersCard,
  MultipleChoiceCard,
  ProductComparisonCard,
  ProductDetailCard,
  ProductRecommendationsCard,
  ProductRenderCard,
  ProfileFormCard,
  SafetyVerdictCard,
  SupplementSuggestionsCard,
  type ProductTapContext,
} from './ToolCards'
import { quickStoreOf } from './product-tap'
import { UserMessageText } from './UserMessageText'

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

function ChatTool({ message, pendingId, onSend, tap }: { message: ChatMessage; pendingId: string | null; onSend?: (text: string) => void; tap: ProductTapContext }) {
  const { submitToolUse, activeChatId } = useChatContext()
  const content = toolContent(message)
  if (!content) return null
  if (content.tool_type === 'user_profile_form_submission' || content.tool_type === 'multiple_choice_answers') return null
  if (content.tool_type === 'multiple_choice_questions' && content.tool_use_id === pendingId && !content.submitted) return null
  switch (content.tool_type) {
    case 'product_render':
      return <ProductRenderCard content={content} tap={tap} />
    case 'answer_card':
      return <AnswerCard content={content} tap={tap} />
    case 'product_recommendations':
      return <ProductRecommendationsCard content={content} tap={tap} />
    case 'product_detail_inline':
      return <ProductDetailCard content={content} tap={tap} />
    case 'product_comparison_inline':
      return <ProductComparisonCard products={content.products} verdict={content.verdict} />
    case 'supplement_suggestions':
      return <SupplementSuggestionsCard content={content} />
    case 'multiple_choice_questions':
      return <MultipleChoiceCard content={content} />
    case 'safety_verdict':
      return <SafetyVerdictCard content={content} />
    case 'conversation_starters':
      return onSend ? <ConversationStartersCard content={content} onPick={onSend} /> : <ConversationStartersCard content={content} />
    case 'start_purchase_task':
      return activeChatId === null ? null : <StartCard chatId={activeChatId} toolUseId={content.tool_use_id} decoded={content.result ?? null} />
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
      return <Text className="text-muted">Unsupported content type.</Text>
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
    activeChatId,
    activeEntry,
    conversations,
    isInitialized,
    isHistoryOpen,
    setHistoryOpen,
    drafts,
    loadDraft,
    saveDraft,
    sendMessage,
    submitMcqAnswers,
    retryLastTurn,
    stopTurn,
    canStopActive,
    switchConversation,
    createConversation,
    endActiveChat,
  } = useChatContext()
  const [sheetProductId, setSheetProductId] = useState<string | null>(null)
  const [background] = useCSSVariable(['--color-background']).map(cssColor)
  const scroller = useRef<KeyboardChatScrollViewRef>(null)
  const stick = useStickToEnd(scroller, activeEntry.isStreaming, activeChatId)
  const messages = activeEntry.messages
  const pending = messages.find(message => {
    const content = toolContent(message)
    return content?.tool_type === 'multiple_choice_questions'
      && content.tool_use_id === activeEntry.pendingToolUseId
      && !content.submitted
  })
  const pendingContent = pending ? toolContent(pending) : null
  const lockOf = useCallback((state: AgentUiState) => (activeChatId === null ? null : composerLockOf(state, activeChatId)), [activeChatId])
  const lock = useAgentUiSelector(lockOf)
  const agentCovers = useAgentUiSelector(agentUiCovers) === true
  useEffect(() => {
    if (agentCovers) setSheetProductId(null)
  }, [agentCovers])
  const state = composerStateOf(activeEntry, lock, { initialized: isInitialized, authLoading: loading })
  const showStop = state.action === 'stop' && canStopActive
  const composerDisabled = state.send === 'disabled'
  const composerEditable = state.action === 'stop' && !canStopActive ? false : state.editable
  const placeholder = activeEntry.chatEnded ? 'This chat has ended' : lock === null ? 'Ask anything' : COMPOSER_LOCK_COPY[lock]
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
  const showWelcome = messages.length === 0 && !activeEntry.isStreaming && !activeEntry.loadError

  if (!loading && !user) return <Redirect href="/sign-in" />

  const dismissKeyboard = () => { void KeyboardController.dismiss() }
  const keyboardOffset = insets.bottom - KEYBOARD_GAP
  const openHistory = () => {
    dismissKeyboard()
    setHistoryOpen(true)
  }

  return (
    <>
      <Drawer
        open={isHistoryOpen}
        onOpen={() => setHistoryOpen(true)}
        onClose={() => setHistoryOpen(false)}
        drawerPosition="right"
        drawerType="slide"
        keyboardDismissMode="on-drag"
        onGestureStart={dismissKeyboard}
        drawerStyle={{ width: '80%', backgroundColor: background }}
        renderDrawerContent={() => (
          <HistoryDrawer
            isOpen={isHistoryOpen}
            conversations={conversations}
            activeChatId={activeChatId}
            drafts={drafts}
            email={user?.email ?? null}
            onSelect={chatId => { void switchConversation(chatId) }}
            onNewChat={createConversation}
            onSignOut={() => { void signOut() }}
          />
        )}
      >
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
          <ChatHeader
            title={chatTitle(conversations, activeChatId)}
            showNewChat={isChatDirty(activeChatId, activeEntry)}
            canEndChat={canEndChat(activeEntry)}
            onNewChat={createConversation}
            onOpenHistory={openHistory}
            onEndChat={endActiveChat}
          />

          {!isInitialized || loading ? (
            <View className="flex-1 items-center justify-center">
              <Spinner accessibilityLabel="Loading" />
            </View>
          ) : (
            <KeyboardChatScrollView
              ref={scroller}
              className="flex-1"
              contentContainerClassName={showWelcome ? 'p-4 pb-6 grow' : 'p-4 pb-6'}
              offset={keyboardOffset}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={16}
              onLayout={stick.onLayout}
              onScroll={stick.onScroll}
              onScrollBeginDrag={stick.onScrollBeginDrag}
              onScrollEndDrag={stick.onScrollEndDrag}
              onMomentumScrollEnd={stick.onMomentumScrollEnd}
              onContentSizeChange={stick.onContentSizeChange}
            >
              <Pressable accessible={false} className="grow" onPress={dismissKeyboard}>
                {activeEntry.loadError ? (
                  <Text className="text-danger">{LOAD_ERROR_TEXT[activeEntry.loadError]}</Text>
                ) : null}
                {showWelcome ? (
                  <View className="flex-1 justify-center py-12">
                    <Text accessibilityRole="header" className="text-[28px] text-foreground">What can we help with?</Text>
                  </View>
                ) : null}
                {messages.map((message, index) => {
                  if (message.role === 'user' && typeof message.content === 'string') {
                    return (
                      <View key={message.id ?? index} className="self-end max-w-4/5 mb-3 bg-surface rounded-2xl p-3 border border-border">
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
                  const tap: ProductTapContext = { store: quickStoreOf(shownSteps), canAsk: lock === null && !activeEntry.isStreaming, onSend: text => { void sendMessage(text) } }
                  return (
                    <View key={message.id ?? index} className="mb-4 gap-1.5">
                      <Text className="text-xs tracking-widest text-accent">KYALOON</Text>
                      {shownSteps.length > 0 ? (
                        <View className="gap-0.5">
                          {shownSteps.map(step => (
                            <Text key={step.tool_use_id} className="text-muted">{step.label} · {step.status}</Text>
                          ))}
                        </View>
                      ) : null}
                      {group.map((part, partIndex) => {
                        if (typeof part.content === 'string' && part.role === 'assistant') {
                          if (part.kind === 'reasoning') return null
                          return (
                            <View key={part.id ?? partIndex}>
                              <ChatMarkdown content={part.content} />
                              {part.stopped ? <Text className="text-xs text-muted">Stopped</Text> : null}
                            </View>
                          )
                        }
                        return <ChatTool key={part.id ?? partIndex} message={part} pendingId={activeEntry.pendingToolUseId} onSend={composerDisabled ? undefined : text => { void sendMessage(text) }} tap={tap} />
                      })}
                    </View>
                  )
                })}
                {awaitingResponse ? (
                  <View className="mb-4 gap-1.5">
                    <Text className="text-xs tracking-widest text-accent">KYALOON</Text>
                    {pendingSteps.map(step => (
                      <Text key={step.tool_use_id} className="text-muted">{step.label} · {step.status}</Text>
                    ))}
                    {pendingSteps.length === 0 ? <Text className="text-muted">Thinking…</Text> : <Spinner />}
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
                    key={pendingContent.tool_use_id}
                    content={pendingContent}
                    onSubmit={answers => { void submitMcqAnswers(pendingContent.tool_use_id, answers) }}
                  />
                </View>
              ) : null}

              {stick.showJumpButton ? (
                <View className="items-center pb-2">
                  <ScrollToEndButton onPress={stick.jumpToEnd} />
                </View>
              ) : null}

              {activeEntry.chatEnded ? (
                <Button variant="ghost" className="mx-4 mt-2" onPress={createConversation}>
                  <Button.Label>Start a new chat</Button.Label>
                </Button>
              ) : null}
              <PageReturnBar activeChatId={activeChatId} />
              <ChatComposer
                disabled={composerDisabled}
                editable={composerEditable}
                action={showStop ? 'stop' : 'send'}
                onStop={stopTurn}
                placeholder={placeholder}
                onSend={(text, opts) => { void sendMessage(text, opts) }}
                draftKey={draftKeyFor(activeChatId)}
            ended={activeEntry.chatEnded}
                loadDraft={loadDraft}
                saveDraft={saveDraft}
              />
            </View>
          </KeyboardStickyView>
        </View>
      </Drawer>

      <ProductSheet productId={sheetProductId} onClose={() => setSheetProductId(null)} />
    </>
  )
}
