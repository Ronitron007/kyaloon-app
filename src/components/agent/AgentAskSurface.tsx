import { useEffect, useState, type ReactElement } from 'react'
import { Linking, ScrollView, Text, View } from 'react-native'
import { BottomSheet, Button, LinkButton, Separator } from 'heroui-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CONSENT_COPY, SHEET_COPY } from './agent-ui-copy'
import type { Surface, UiAction } from './agent-ui-model'
import { CLOSED_SHEET, SWAP_INERT_MS, askCopyOf, choiceButtonsOf, listingRowsOf, reviewOf, sheetLive, sheetOf, sheetSettled, type AskSurface, type FactRow, type SheetState } from './agent-ui-view'
import { pressHandlers, sheetMotion } from './agent-ui-trace'
import { BUYING_AGENT_NOTICE, OWNER_VALUE_MARKER, type NoticeBlock } from './consent-notice'

type Dispatch = (action: UiAction) => void

const SHEET_MOTION = sheetMotion()

export function FactRows({ rows }: { readonly rows: readonly FactRow[] }): ReactElement {
  return (
    <View className="gap-1.5">
      {rows.map((row) => (
        <View key={row.label} className="flex-row justify-between gap-4">
          <Text className="text-base text-muted">{row.label}</Text>
          <Text className={row.strong ? 'shrink text-right text-base font-semibold text-foreground' : 'shrink text-right text-base text-foreground'}>{row.value}</Text>
        </View>
      ))}
    </View>
  )
}

function Lines({ heading, lines }: { readonly heading: string; readonly lines: readonly string[] }): ReactElement | null {
  if (lines.length === 0) return null
  return (
    <View className="gap-1">
      <Text className="text-sm font-semibold text-muted">{heading}</Text>
      {lines.map((line, index) => (
        <Text key={`${index}:${line}`} className="text-base text-foreground">
          {line}
        </Text>
      ))}
    </View>
  )
}

function ReviewRows({ surface }: { readonly surface: AskSurface }): ReactElement | null {
  if (surface.ask.family !== 'payment') return null
  const review = reviewOf(surface.ask.input, surface.task)
  return (
    <View className="gap-3">
      <View className="gap-2">
        {review.lines.map((line, index) => (
          <View key={`${index}:${line.title}`} className="flex-row justify-between gap-4">
            <View className="shrink gap-0.5">
              <Text className="text-base text-foreground">{line.title}</Text>
              <Text className="text-sm text-muted">{line.detail}</Text>
            </View>
            <Text className="text-base text-foreground">{line.amount}</Text>
          </View>
        ))}
      </View>
      <Separator />
      <FactRows rows={[...review.before, review.total, ...review.after]} />
      {review.flags.map((flag) => (
        <Text key={flag} className="text-base text-warning">
          {flag}
        </Text>
      ))}
    </View>
  )
}

function ListingRows({ surface }: { readonly surface: AskSurface }): ReactElement | null {
  if (surface.ask.family !== 'listing') return null
  const rows = listingRowsOf(surface.ask.input, surface.task)
  return (
    <View className="gap-3">
      <Lines heading={SHEET_COPY.youChose} lines={rows.chose} />
      <Separator />
      <Lines heading={SHEET_COPY.onPage} lines={rows.onPage} />
    </View>
  )
}

interface AskCardProps {
  readonly surface: AskSurface
  readonly live: boolean
  readonly onOpenChat: (chatId: string) => void
  readonly dispatch: Dispatch
}

function AskCard({ surface, live, onOpenChat, dispatch }: AskCardProps): ReactElement {
  const { ask } = surface
  const copy = askCopyOf(ask, surface.task)
  return (
    <View pointerEvents={live ? 'auto' : 'none'} accessibilityElementsHidden={!live} className="gap-4 px-5 pb-8 pt-2">
      <View className="gap-1.5">
        <BottomSheet.Title>{copy.title}</BottomSheet.Title>
        {copy.body === null ? null : <BottomSheet.Description className="text-base">{copy.body}</BottomSheet.Description>}
      </View>
      {copy.notes.map((note) => (
        <Text key={note} className="text-base text-warning">
          {note}
        </Text>
      ))}
      <ListingRows surface={surface} />
      <ReviewRows surface={surface} />
      {copy.facts.map((fact) => (
        <Text key={fact} className="text-base text-foreground">
          {fact}
        </Text>
      ))}
      {copy.agentSays === null ? null : (
        <View className="gap-0.5">
          <Text className="text-sm text-muted">{SHEET_COPY.agentSays}</Text>
          <Text className="text-sm text-muted">{copy.agentSays}</Text>
        </View>
      )}
      {surface.elsewhere ? (
        <View className="gap-2">
          <Separator />
          <Text className="text-base text-foreground">{SHEET_COPY.elsewhere}</Text>
          <Button variant="outline" isDisabled={!live} onPress={() => onOpenChat(ask.chatId)}>
            <Button.Label>{SHEET_COPY.openChat}</Button.Label>
          </Button>
        </View>
      ) : null}
      <View className="gap-2">
        {choiceButtonsOf(surface.choices, surface.enabled, live).map((button) => (
          <Button key={button.choice} variant={button.tone} isDisabled={button.disabled} {...pressHandlers('sheet', ask.key, button.choice, () => dispatch({ type: 'choose', key: ask.key, choice: button.choice }))}>
            <Button.Label>{button.label}</Button.Label>
          </Button>
        ))}
      </View>
    </View>
  )
}

function ignoreClose(): void {}

interface AskSheetProps {
  readonly surface: Surface
  readonly onOpenChat: (chatId: string) => void
  readonly dispatch: Dispatch
}

function AskSheet({ surface, onOpenChat, dispatch }: AskSheetProps): ReactElement {
  const [kept, setKept] = useState<SheetState>(CLOSED_SHEET)
  const sheet = sheetOf(kept, surface)
  if (sheet !== kept) setKept(sheet)
  const card = sheet.card
  const settling = sheet.inert && card !== null ? card.ask.key : null
  useEffect(() => {
    if (settling === null) return
    const timer = setTimeout(() => setKept((current) => sheetSettled(current, settling)), SWAP_INERT_MS)
    return () => clearTimeout(timer)
  }, [settling])
  return (
    <BottomSheet isOpen={sheet.open} onOpenChange={ignoreClose}>
      <BottomSheet.Portal>
        <BottomSheet.Overlay isCloseOnPress={false} />
        <BottomSheet.Content enablePanDownToClose={false} enableOverDrag={false} {...SHEET_MOTION}>
          {card === null ? null : <AskCard key={card.ask.key} surface={card} live={sheetLive(sheet)} onOpenChat={onOpenChat} dispatch={dispatch} />}
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  )
}

function NoticeBlockView({ block }: { readonly block: NoticeBlock }): ReactElement {
  switch (block.kind) {
    case 'title':
      return (
        <Text accessibilityRole="header" className="text-2xl font-semibold text-foreground">
          {block.text}
        </Text>
      )
    case 'paragraph':
      return <Text className="text-base text-foreground">{block.text}</Text>
    case 'note':
      return <Text className="text-base font-semibold text-foreground">{block.text}</Text>
    case 'list':
      return (
        <View className="gap-2">
          <Text accessibilityRole="header" className="text-lg font-semibold text-foreground">
            {block.heading}
          </Text>
          {block.items.map((item) => (
            <View key={item} className="flex-row gap-2">
              <Text className="text-base text-foreground">•</Text>
              <Text className="shrink text-base text-foreground">{item}</Text>
            </View>
          ))}
        </View>
      )
  }
}

function ConsentOverlay({ dispatch }: { readonly dispatch: Dispatch }): ReactElement {
  const insets = useSafeAreaInsets()
  const safeArea = { paddingTop: insets.top, paddingBottom: insets.bottom }
  const privacyUrl = BUYING_AGENT_NOTICE.links.privacy_policy_url
  return (
    <View accessibilityViewIsModal className="absolute inset-0 bg-background" style={safeArea}>
      <ScrollView className="flex-1" contentContainerClassName="gap-5 px-5 py-6">
        {BUYING_AGENT_NOTICE.blocks.map((block, index) => (
          <NoticeBlockView key={`${block.kind}:${index}`} block={block} />
        ))}
        {privacyUrl !== null ? (
          <LinkButton className="self-start" onPress={() => void Linking.openURL(privacyUrl)}>
            <LinkButton.Label>{CONSENT_COPY.privacy}</LinkButton.Label>
          </LinkButton>
        ) : __DEV__ ? (
          <Text className="text-base text-danger">{`${CONSENT_COPY.privacy}: ${OWNER_VALUE_MARKER}`}</Text>
        ) : null}
      </ScrollView>
      <View className="flex-row gap-3 border-t border-separator px-5 py-3">
        <Button className="flex-1" size="lg" variant="secondary" onPress={() => dispatch({ type: 'consent_declined' })}>
          <Button.Label>{CONSENT_COPY.notNow}</Button.Label>
        </Button>
        <Button className="flex-1" size="lg" variant="secondary" onPress={() => dispatch({ type: 'consent_agreed' })}>
          <Button.Label>{CONSENT_COPY.agree}</Button.Label>
        </Button>
      </View>
    </View>
  )
}

export interface AgentAskSurfaceProps {
  readonly surface: Surface
  readonly onOpenChat: (chatId: string) => void
  readonly dispatch: Dispatch
}

export function AgentAskSurface({ surface, onOpenChat, dispatch }: AgentAskSurfaceProps): ReactElement {
  return (
    <>
      {surface.kind === 'consent' ? <ConsentOverlay dispatch={dispatch} /> : null}
      <AskSheet surface={surface} onOpenChat={onOpenChat} dispatch={dispatch} />
    </>
  )
}
