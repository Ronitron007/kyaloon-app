import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Keyboard, Linking, ScrollView, Text, View, useWindowDimensions, type ScrollViewInstance } from 'react-native'
import { BottomSheet, Button, LinkButton, Separator } from 'heroui-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CONSENT_COPY, PAGE_SWITCH_COPY, SHEET_COPY } from './agent-ui-copy'
import type { Surface, UiAction } from './agent-ui-model'
import { CLOSED_SHEET, sheetBoundsOf, sheetCardOf, sheetOf, sheetWakeIn, type AskCardView, type CardBlock, type FactRow, type ListingRows as ListingRowsView, type PinnedBlock, type ReviewLine, type SheetState } from './agent-ui-view'
import { pressHandlers, sheetMotion, sheetTouch, traceSheetState } from './agent-ui-trace'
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

function ReviewRows({ lines, rows }: { readonly lines: readonly ReviewLine[]; readonly rows: readonly FactRow[] }): ReactElement {
  return (
    <View className="gap-3">
      <View className="gap-2">
        {lines.map((line, index) => (
          <View key={`${index}:${line.title}`} className="flex-row justify-between gap-4">
            <View className="shrink gap-0.5">
              <Text className="text-base text-foreground">{line.title}</Text>
              <Text className="text-sm text-muted">{line.detail}</Text>
            </View>
            <Text className="text-base text-foreground">{line.amount}</Text>
          </View>
        ))}
      </View>
      {rows.length === 0 ? null : (
        <>
          <Separator />
          <FactRows rows={rows} />
        </>
      )}
    </View>
  )
}

function ListingRows({ rows }: { readonly rows: ListingRowsView }): ReactElement {
  return (
    <View className="gap-3">
      <Lines heading={SHEET_COPY.youChose} lines={rows.chose} />
      <Separator />
      <Lines heading={SHEET_COPY.onPage} lines={rows.onPage} />
    </View>
  )
}

interface CardBlockProps {
  readonly block: CardBlock
  readonly live: boolean
  readonly onOpenChat: (chatId: string) => void
}

function CardBlockView({ block, live, onOpenChat }: CardBlockProps): ReactElement {
  switch (block.kind) {
    case 'heading':
      return (
        <View className="gap-1.5">
          <BottomSheet.Title>{block.title}</BottomSheet.Title>
          {block.body === null ? null : <BottomSheet.Description className="text-base">{block.body}</BottomSheet.Description>}
        </View>
      )
    case 'note':
      return <Text className="text-base text-warning">{block.text}</Text>
    case 'listing':
      return <ListingRows rows={block.rows} />
    case 'review':
      return <ReviewRows lines={block.lines} rows={block.rows} />
    case 'fact':
      return <Text className="text-base text-foreground">{block.text}</Text>
    case 'agent_says':
      return (
        <View className="gap-0.5">
          <Text className="text-sm text-muted">{SHEET_COPY.agentSays}</Text>
          <Text className="text-sm text-muted">{block.text}</Text>
        </View>
      )
    case 'elsewhere':
      return (
        <View className="gap-2">
          <Separator />
          <Text className="text-base text-foreground">{SHEET_COPY.elsewhere}</Text>
          <Button variant="outline" isDisabled={!live} onPress={() => onOpenChat(block.chatId)}>
            <Button.Label>{SHEET_COPY.openChat}</Button.Label>
          </Button>
        </View>
      )
  }
}

function PinnedBlockView({ block }: { readonly block: PinnedBlock }): ReactElement {
  switch (block.kind) {
    case 'total':
      return <FactRows rows={[block.row]} />
    case 'flag':
      return <Text className="text-base text-warning">{block.text}</Text>
  }
}

interface AskCardProps {
  readonly card: AskCardView
  readonly onOpenChat: (chatId: string) => void
  readonly dispatch: Dispatch
}

function AskCard({ card, onOpenChat, dispatch }: AskCardProps): ReactElement {
  const scroll = useRef<ScrollViewInstance>(null)
  useEffect(() => {
    scroll.current?.flashScrollIndicators()
  }, [])
  return (
    <View pointerEvents={card.live ? 'auto' : 'none'} accessibilityElementsHidden={!card.live} className="shrink gap-4 px-5 pb-8 pt-2">
      {card.minimise ? (
        <Button size="sm" variant="outline" className="self-end" isDisabled={!card.live} {...pressHandlers('sheet', card.key, 'minimise', () => dispatch({ type: 'ask_minimised', key: card.key }))}>
          <Button.Label>{PAGE_SWITCH_COPY.see_page}</Button.Label>
        </Button>
      ) : null}
      <ScrollView ref={scroll} className="shrink grow-0" contentContainerClassName="gap-4">
        {card.body.map((block, index) => (
          <CardBlockView key={`${index}:${block.kind}`} block={block} live={card.live} onOpenChat={onOpenChat} />
        ))}
      </ScrollView>
      {card.pinned.length === 0 ? null : (
        <View className="gap-2">
          <Separator />
          {card.pinned.map((block, index) => (
            <PinnedBlockView key={`${index}:${block.kind}`} block={block} />
          ))}
        </View>
      )}
      <View className="gap-2">
        {card.footer.map((button) => (
          <Button key={button.choice} variant={button.tone} isDisabled={button.disabled} {...pressHandlers('sheet', card.key, button.choice, () => dispatch({ type: 'choose', key: card.key, choice: button.choice }))}>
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
  const screen = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [kept, setKept] = useState<SheetState>(CLOSED_SHEET)
  const [, setTick] = useState(0)
  const now = Date.now()
  const sheet = sheetOf(kept, surface, now)
  if (sheet !== kept) setKept(sheet)
  const wake = sheetWakeIn(sheet, now)
  useEffect(() => {
    if (sheet.open) Keyboard.dismiss()
  }, [sheet.open])
  useEffect(() => {
    if (wake === null) return
    const timer = setTimeout(() => setTick((tick) => tick + 1), wake)
    return () => clearTimeout(timer)
  }, [wake])
  const card = sheetCardOf(sheet, now)
  const live = card?.live ?? false
  const key = card?.key ?? null
  useEffect(() => traceSheetState(sheet.open, live, key), [sheet.open, live, key])
  const bounds = sheetBoundsOf(screen, insets)
  return (
    <BottomSheet isOpen={sheet.open} onOpenChange={ignoreClose}>
      <BottomSheet.Portal>
        <BottomSheet.Overlay isCloseOnPress={false} />
        <BottomSheet.Content
          accessible={false}
          enablePanDownToClose={false}
          enableOverDrag={false}
          enableContentPanningGesture={false}
          maxDynamicContentSize={bounds.sheet}
          contentContainerProps={{ style: { maxHeight: bounds.content }, ...sheetTouch(key, live) }}
          {...SHEET_MOTION}
        >
          {card === null ? null : <AskCard key={card.key} card={card} onOpenChat={onOpenChat} dispatch={dispatch} />}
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
