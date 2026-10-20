import { toPaise, type ConfirmListingInput, type Identity, type StopAtPaymentInput, type TaskState } from '../../agent/agent-contracts'
import {
  APPROVAL_COPY,
  BANNER_COPY,
  CHOICE_LABEL,
  CLOSE_PAGE,
  HANDOFF_COPY,
  HAND_BACK_COPY,
  KEEP_CONTROL,
  NOTICE_COPY,
  PAYMENT_FLAG_COPY,
  RECOVERED_COPY,
  RESUME_AGENT,
  REVIEW_COPY,
  SHEET_COPY,
  START_CARD_COPY,
  STATUS_COPY,
  TAP_PAY,
  UPI_FALLBACK,
  VERDICT_COPY,
  fill,
  type CardCopy,
} from './agent-ui-copy'
import {
  UNAVAILABLE_CARD,
  agentTargetOf,
  countdownSeconds,
  paymentFlagsOf,
  presentationOf,
  startCardOf,
  surfaceOf,
  totalLimitOf,
  type AgentUiState,
  type AskFamily,
  type AskKey,
  type AskOf,
  type Banner,
  type Choice,
  type DecodedStart,
  type HandBackView,
  type HandoffAskInput,
  type OpenAsk,
  type StartCardView,
  type Surface,
} from './agent-ui-model'

export interface FactRow {
  readonly label: string
  readonly value: string
  readonly strong: boolean
}

export interface AskCopy {
  readonly title: string
  readonly body: string | null
  readonly facts: readonly string[]
  readonly agentSays: string | null
  readonly notes: readonly string[]
}

export interface ListingRows {
  readonly chose: readonly string[]
  readonly onPage: readonly string[]
}

export interface ReviewLine {
  readonly title: string
  readonly detail: string
  readonly amount: string
}

export interface ReviewView {
  readonly lines: readonly ReviewLine[]
  readonly before: readonly FactRow[]
  readonly total: FactRow
  readonly after: readonly FactRow[]
  readonly flags: readonly string[]
}

export interface BannerText {
  readonly title: string | null
  readonly lines: readonly string[]
  readonly notice: string | null
}

export type ChoiceTone = 'primary' | 'secondary' | 'danger-soft'

export function inrDigits(amount: number): string {
  const paise = toPaise(amount)
  const whole = String(Math.floor(paise / 100))
  const head = whole.slice(0, -3)
  const grouped = head === '' ? whole : `${head.replace(/\B(?=(\d{2})+$)/g, ',')},${whole.slice(-3)}`
  const rest = paise % 100
  return rest === 0 ? grouped : `${grouped}.${String(rest).padStart(2, '0')}`
}

export function rupees(amount: number): string {
  return `₹${inrDigits(amount)}`
}

export function clockTime(ms: number): string {
  const at = new Date(ms)
  const hour = at.getHours()
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(at.getMinutes()).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`
}

function row(label: string, value: string, strong = false): FactRow {
  return { label, value, strong }
}

function startsWithBrand(identity: Identity): boolean {
  const head = identity.name.slice(0, identity.brand.length)
  const next = identity.name.charAt(identity.brand.length)
  return head.toLowerCase() === identity.brand.toLowerCase() && (next === '' || /\s/.test(next))
}

function productLine(identity: Identity): string {
  return startsWithBrand(identity) ? identity.name : `${identity.brand} ${identity.name}`
}

function packLine(identity: Identity): string {
  const pack = identity.packQuantity === undefined || identity.packUnit === undefined ? [] : [`${identity.packQuantity} ${identity.packUnit}`]
  return [...pack, `${identity.strengthPerServing} ${identity.strengthUnit} ${identity.form}`].join(' · ')
}

export function startFactsOf(task: TaskState): readonly FactRow[] {
  const target = agentTargetOf(task)
  const price = target === null ? [] : [row(START_CARD_COPY.price, target.priceSource === 'seed' ? `${rupees(target.expectedPriceInr)} ${START_CARD_COPY.estimate}` : rupees(target.expectedPriceInr))]
  return [
    row(START_CARD_COPY.product, productLine(task.spec.identity)),
    row(START_CARD_COPY.pack, packLine(task.spec.identity)),
    ...(target === null ? [] : [row(START_CARD_COPY.store, target.merchantName ?? target.domain)]),
    ...price,
    row(START_CARD_COPY.quantity, String(task.spec.caps.quantity)),
    row(START_CARD_COPY.unitLimit, rupees(task.spec.caps.max_unit_price_inr)),
    row(START_CARD_COPY.totalLimit, rupees(totalLimitOf(task)), true),
  ]
}

export function startDeadlineOf(task: TaskState): string | null {
  return task.pending === null ? null : fill(START_CARD_COPY.deadline, { time: clockTime(task.pending.expires_at) })
}

export type ClosedStartCard = Exclude<StartCardView, { readonly kind: 'open' }>

export type StartBusy = NonNullable<Extract<StartCardView, { readonly kind: 'open' }>['busy']>

type ClosedOutcome = Extract<StartCardView, { readonly kind: 'closed' }>['outcome']

const DECODED_OUTCOME: { readonly [D in DecodedStart]: ClosedOutcome } = {
  started: 'started',
  cancelled: 'cancelled',
  contract_mismatch: 'gone',
}

export function startCardFor(state: AgentUiState | null, chatId: string, toolUseId: string, decoded: DecodedStart | null): StartCardView {
  const card = state === null ? UNAVAILABLE_CARD : startCardOf(state, chatId, toolUseId, decoded)
  if (card.kind !== 'unavailable' || decoded === null) return card
  return { kind: 'closed', outcome: DECODED_OUTCOME[decoded], canWatch: false, cancelLate: false }
}

const OUTCOME_LINE: { readonly [O in ClosedOutcome]: string } = {
  started: START_CARD_COPY.started,
  cancelled: START_CARD_COPY.cancelled,
  gone: START_CARD_COPY.gone,
}

const UNAVAILABLE_LINE: { readonly [R in Extract<StartCardView, { readonly kind: 'unavailable' }>['reason']]: string } = {
  no_agent: START_CARD_COPY.noAgent,
  halted: START_CARD_COPY.halted,
}

export function closedLineOf(card: ClosedStartCard): string {
  switch (card.kind) {
    case 'unavailable':
      return UNAVAILABLE_LINE[card.reason]
    case 'waiting':
      return START_CARD_COPY.waiting
    case 'closed':
      return card.cancelLate ? START_CARD_COPY.cancelLate : OUTCOME_LINE[card.outcome]
  }
}

const BUSY_LINE: { readonly [B in StartBusy]: string } = {
  starting: START_CARD_COPY.starting,
  cancelling: START_CARD_COPY.cancelling,
  consent: START_CARD_COPY.consent,
}

export function busyLineOf(busy: StartBusy): string {
  return BUSY_LINE[busy]
}

function limitValues(task: TaskState | null): Readonly<Record<string, string>> {
  if (task === null) return {}
  return {
    max_unit_price_inr: inrDigits(task.spec.caps.max_unit_price_inr),
    max_total_inr: inrDigits(totalLimitOf(task)),
    quantity: String(task.spec.caps.quantity),
  }
}

function complete(template: string, values: Readonly<Record<string, string>>): string | null {
  const filled = fill(template, values)
  return /\{\w+\}/.test(filled) ? null : filled
}

function handoffCopy(input: HandoffAskInput): CardCopy {
  return input.kind === 'approval' ? APPROVAL_COPY[input.approval] : HANDOFF_COPY[input.kind]
}

const LIMIT_FACTS = [SHEET_COPY.unitLimit, SHEET_COPY.totalLimit]

function handoffFacts(ask: AskOf<'resolve'> | AskOf<'commit'> | AskOf<'approve'>): readonly string[] {
  switch (ask.family) {
    case 'resolve':
    case 'commit':
      return []
    case 'approve':
      if (ask.input.kind === 'outside_host') return [SHEET_COPY.website]
      return ask.input.kind === 'approval' ? LIMIT_FACTS : []
  }
}

function notesOf(ask: OpenAsk): readonly string[] {
  return [...(ask.recovered ? [RECOVERED_COPY[ask.family]] : []), ...(ask.notice === null ? [] : [NOTICE_COPY[ask.notice]])]
}

export function askCopyOf(ask: OpenAsk, task: TaskState | null): AskCopy {
  const notes = notesOf(ask)
  switch (ask.family) {
    case 'listing': {
      const copy = VERDICT_COPY[ask.input.verdict]
      return { title: copy.title, body: copy.body, facts: [], agentSays: ask.input.evidence, notes }
    }
    case 'payment':
      return { title: STATUS_COPY.at_payment, body: REVIEW_COPY.caption, facts: [], agentSays: null, notes }
    case 'resolve':
    case 'commit':
    case 'approve': {
      const copy = handoffCopy(ask.input)
      const values = ask.input.host === undefined ? limitValues(task) : { ...limitValues(task), host: ask.input.host }
      const facts = handoffFacts(ask).flatMap((line) => complete(line, values) ?? [])
      return { title: copy.title, body: complete(copy.body, values), facts, agentSays: ask.input.reason, notes }
    }
  }
}

export function listingRowsOf(input: ConfirmListingInput, task: TaskState | null): ListingRows {
  const chose = task === null ? [] : [productLine(task.spec.identity), packLine(task.spec.identity)]
  const observed = input.observed
  const onPage = observed === undefined ? [] : [observed.title, observed.pack, observed.strength, observed.seller].flatMap((line) => line ?? [])
  return { chose, onPage }
}

export function reviewOf(input: StopAtPaymentInput, task: TaskState | null): ReviewView {
  const values = limitValues(task)
  return {
    lines: input.lines.map((line) => ({
      title: line.title,
      detail: [line.pack, line.seller, `${line.quantity} × ${rupees(line.unit_price_inr)}`].flatMap((part) => part ?? []).join(' · '),
      amount: rupees(line.line_total_inr),
    })),
    before: [
      ...(input.fees_inr === undefined ? [] : [row(REVIEW_COPY.fees, rupees(input.fees_inr))]),
      ...(input.discount_inr === undefined ? [] : [row(REVIEW_COPY.discount, `−${rupees(input.discount_inr)}`)]),
      ...(input.coupon === undefined ? [] : [row(REVIEW_COPY.coupon, input.coupon)]),
    ],
    total: row(REVIEW_COPY.total, rupees(input.total_inr), true),
    after: [
      ...(input.address_label === undefined ? [] : [row(REVIEW_COPY.address, input.address_label)]),
      ...(input.delivery_slot === undefined ? [] : [row(REVIEW_COPY.slot, input.delivery_slot)]),
    ],
    flags: paymentFlagsOf(input, task).map((flag) => fill(PAYMENT_FLAG_COPY[flag], values)),
  }
}

const BANNER_LINES: { readonly [F in AskFamily]: readonly string[] } = {
  listing: [],
  approve: [],
  resolve: [BANNER_COPY.resolve],
  commit: [BANNER_COPY.commit],
  payment: [BANNER_COPY.payment, TAP_PAY, UPI_FALLBACK],
}

export function bannerTextOf(banner: Banner, task: TaskState | null): BannerText {
  if (banner.kind === 'free') return { title: null, lines: [banner.stopped ? BANNER_COPY.stopped : BANNER_COPY.free], notice: banner.notice === null ? null : NOTICE_COPY[banner.notice] }
  const { ask } = banner
  return {
    title: ask.family === 'payment' ? null : askCopyOf(ask, task).title,
    lines: banner.handingBack ? [BANNER_COPY.handingBack] : BANNER_LINES[ask.family],
    notice: banner.handingBack || ask.notice === null ? null : NOTICE_COPY[ask.notice],
  }
}

export function freeActionOf(banner: Extract<Banner, { readonly kind: 'free' }>): string {
  return banner.stopped ? CLOSE_PAGE : RESUME_AGENT
}

const CHOICE_ROLE: { readonly [C in Choice]: 'forward' | 'other' | 'ending' } = {
  accept: 'forward',
  take_over: 'forward',
  resume: 'forward',
  approve: 'forward',
  pay: 'forward',
  paid: 'forward',
  reject: 'other',
  cannot: 'other',
  decline: 'other',
  give_back: 'other',
  not_paid: 'other',
  end: 'ending',
  do_not_buy: 'ending',
}

export function choiceTone(choices: readonly Choice[], choice: Choice): ChoiceTone {
  const role = CHOICE_ROLE[choice]
  if (role === 'ending') return 'danger-soft'
  return role === 'forward' && choices[0] === choice ? 'primary' : 'secondary'
}

export interface ChoiceButton {
  readonly choice: Choice
  readonly label: string
  readonly tone: ChoiceTone
  readonly disabled: boolean
}

export function choiceButtonsOf(choices: readonly Choice[], enabled: readonly Choice[], live: boolean): readonly ChoiceButton[] {
  return choices.map((choice) => ({ choice, label: CHOICE_LABEL[choice], tone: choiceTone(choices, choice), disabled: !live || !enabled.includes(choice) }))
}

export type AskSurface = Extract<Surface, { readonly kind: 'ask' }>

export type CardBlock =
  | { readonly kind: 'heading'; readonly title: string; readonly body: string | null }
  | { readonly kind: 'note'; readonly text: string }
  | { readonly kind: 'listing'; readonly rows: ListingRows }
  | { readonly kind: 'review'; readonly lines: readonly ReviewLine[]; readonly rows: readonly FactRow[] }
  | { readonly kind: 'fact'; readonly text: string }
  | { readonly kind: 'agent_says'; readonly text: string }
  | { readonly kind: 'elsewhere'; readonly chatId: string }

export type PinnedBlock = { readonly kind: 'total'; readonly row: FactRow } | { readonly kind: 'flag'; readonly text: string }

export interface AskCardView {
  readonly key: AskKey
  readonly live: boolean
  readonly body: readonly CardBlock[]
  readonly pinned: readonly PinnedBlock[]
  readonly footer: readonly ChoiceButton[]
}

interface FamilyParts {
  readonly body: readonly CardBlock[]
  readonly pinned: readonly PinnedBlock[]
}

function familyParts(ask: OpenAsk, task: TaskState | null): FamilyParts {
  switch (ask.family) {
    case 'listing':
      return { body: [{ kind: 'listing', rows: listingRowsOf(ask.input, task) }], pinned: [] }
    case 'payment': {
      const review = reviewOf(ask.input, task)
      return {
        body: [{ kind: 'review', lines: review.lines, rows: [...review.before, ...review.after] }],
        pinned: [{ kind: 'total', row: review.total }, ...review.flags.map((text): PinnedBlock => ({ kind: 'flag', text }))],
      }
    }
    case 'resolve':
    case 'commit':
    case 'approve':
      return { body: [], pinned: [] }
  }
}

export function askCardOf(surface: AskSurface, live: boolean): AskCardView {
  const { ask, task } = surface
  const copy = askCopyOf(ask, task)
  const family = familyParts(ask, task)
  const body: readonly CardBlock[] = [
    { kind: 'heading', title: copy.title, body: copy.body },
    ...copy.notes.map((text): CardBlock => ({ kind: 'note', text })),
    ...family.body,
    ...copy.facts.map((text): CardBlock => ({ kind: 'fact', text })),
    ...(copy.agentSays === null ? [] : [{ kind: 'agent_says', text: copy.agentSays } satisfies CardBlock]),
    ...(surface.elsewhere ? [{ kind: 'elsewhere', chatId: ask.chatId } satisfies CardBlock] : []),
  ]
  return { key: ask.key, live, body, pinned: family.pinned, footer: choiceButtonsOf(surface.choices, surface.enabled, live) }
}

export const SWAP_INERT_MS = 300

const REOPEN_INERT_MS = 1000

export interface SheetState {
  readonly card: AskSurface | null
  readonly open: boolean
  readonly settleAt: number | null
  readonly closedAt: number | null
}

export const CLOSED_SHEET: SheetState = { card: null, open: false, settleAt: null, closedAt: null }

function settleAfterSwap(shown: string | null, settleAt: number | null, next: string, now: number): number | null {
  if (shown === null) return null
  return shown === next ? settleAt : now + SWAP_INERT_MS
}

function settleOnOpen(sheet: SheetState, next: AskKey, now: number): number | null {
  if (sheet.open) return settleAfterSwap(sheet.card?.ask.key ?? null, sheet.settleAt, next, now)
  return sheet.closedAt !== null && now - sheet.closedAt < REOPEN_INERT_MS ? now + SWAP_INERT_MS : null
}

function liveAt(settleAt: number | null, now: number): boolean {
  return settleAt === null || now >= settleAt
}

function wakeIn(settleAt: number | null, now: number): number | null {
  return settleAt === null || now >= settleAt ? null : settleAt - now
}

export function sheetOf(sheet: SheetState, surface: Surface, now: number): SheetState {
  if (surface.kind !== 'ask') return sheet.open ? { card: sheet.card, open: false, settleAt: null, closedAt: now } : sheet
  if (sheet.open && sheet.card === surface) return sheet
  return { card: surface, open: true, settleAt: settleOnOpen(sheet, surface.ask.key, now), closedAt: null }
}

export function sheetLive(sheet: SheetState, now: number): boolean {
  return sheet.open && liveAt(sheet.settleAt, now)
}

export function sheetWakeIn(sheet: SheetState, now: number): number | null {
  return sheet.open ? wakeIn(sheet.settleAt, now) : null
}

export function sheetCardOf(sheet: SheetState, now: number): AskCardView | null {
  return sheet.card === null ? null : askCardOf(sheet.card, sheetLive(sheet, now))
}

const SHEET_HANDLE_HEIGHT = 24

const SHEET_TOP_GAP = 12

export interface SheetBounds {
  readonly sheet: number
  readonly content: number
}

export function sheetBoundsOf(screen: { readonly height: number }, insets: { readonly top: number }): SheetBounds {
  const sheet = screen.height - insets.top - SHEET_TOP_GAP
  return { sheet, content: sheet - SHEET_HANDLE_HEIGHT }
}

export type BannerKey = AskKey | 'free'

export interface BannerSwap {
  readonly key: BannerKey | null
  readonly settleAt: number | null
}

export const NO_BANNER: BannerSwap = { key: null, settleAt: null }

function bannerKeyOf(banner: Banner | null): BannerKey | null {
  if (banner === null) return null
  return banner.kind === 'free' ? 'free' : banner.ask.key
}

export function bannerSwapOf(swap: BannerSwap, banner: Banner | null, now: number): BannerSwap {
  const key = bannerKeyOf(banner)
  if (key === swap.key) return swap
  return { key, settleAt: key === null ? null : settleAfterSwap(swap.key, swap.settleAt, key, now) }
}

export function bannerWakeIn(swap: BannerSwap, now: number): number | null {
  return wakeIn(swap.settleAt, now)
}

export type BannerView =
  | { readonly kind: 'free'; readonly key: 'free'; readonly live: boolean; readonly text: BannerText; readonly label: string; readonly disabled: boolean }
  | { readonly kind: 'ask'; readonly key: AskKey; readonly live: boolean; readonly text: BannerText; readonly buttons: readonly ChoiceButton[] }

export function bannerViewOf(banner: Banner, task: TaskState | null, swap: BannerSwap, now: number): BannerView {
  const live = liveAt(swap.settleAt, now)
  const text = bannerTextOf(banner, task)
  if (banner.kind === 'free') return { kind: 'free', key: 'free', live, text, label: freeActionOf(banner), disabled: !banner.canResume || !live }
  return { kind: 'ask', key: banner.ask.key, live, text, buttons: choiceButtonsOf(banner.choices, banner.enabled, live) }
}

export interface HandBackText {
  readonly line: string | null
  readonly keep: string | null
}

export function handBackTextOf(view: HandBackView | null, now: number): HandBackText {
  if (view === null) return { line: null, keep: null }
  const keep = HAND_BACK_COPY[view.kind].keep ? KEEP_CONTROL : null
  if (view.kind === 'countdown') return { line: HAND_BACK_COPY.countdown.line(countdownSeconds(view.endsAt, now)), keep }
  return { line: HAND_BACK_COPY[view.kind].line, keep }
}

export interface HandBackLine {
  readonly text: string
}

export function handBackLineOf(view: HandBackView | null, now: number): HandBackLine | null {
  return view === null ? null : { text: handBackTextOf(view, now).line ?? '' }
}

const WATCH_TAP_SLOP = 10

const WATCH_TAP_HOLD_MS = 60_000

export interface WatchTapBuilder<T> {
  runOnJS(runOnJS: boolean): T
  enabled(enabled: boolean): T
  maxDistance(distance: number): T
  maxDuration(duration: number): T
  onEnd(callback: (event: unknown, success: boolean) => void): T
}

export function watchTapOf<T extends WatchTapBuilder<T>>(tap: T, canTakeOver: boolean, takeOver: () => void): T {
  return tap
    .runOnJS(true)
    .enabled(canTakeOver)
    .maxDistance(WATCH_TAP_SLOP)
    .maxDuration(WATCH_TAP_HOLD_MS)
    .onEnd((_event, success) => {
      if (success) takeOver()
    })
}

export function agentUiCovers(state: AgentUiState): boolean {
  return presentationOf(state).kind !== 'hidden' || surfaceOf(state).kind !== 'none'
}
