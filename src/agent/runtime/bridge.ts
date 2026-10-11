import { z } from 'zod/v4'
import {
  Action,
  ActionReason,
  ActionStatus,
  DurationMs,
  FieldClass,
  Hostname,
  READ_BLOCK_UNITS,
  READ_LINE_UNITS,
  ReadKind,
  Ref,
  Role,
  SECRET_FIELD_CLASSES,
  SECRET_MARKER,
  STATUS_REASONS,
  Signals,
  Stage,
  isWellFormedUnicode,
  type FrameClass,
  type LayerKind,
  type ObservationItem,
} from '../agent-contracts'

export const BRIDGE_VERSION = 1

const LABEL_UNITS = 120
const STATIC_TEXT_UNITS = 300
const LANDMARK_UNITS = 40
const DETAIL_UNITS = 200
const MAX_LAYERS = 8
const MAX_LAYER_ITEMS = 30
const MAX_FRAMES = 10
const MAX_LANDMARKS = 5
const MAX_COMBOBOX_OPTIONS = 20
export const DOCUMENT_REF_SPAN = 10_000_000
const MAX_REF = 2_147_483_647
const LINE_BREAK = /[\u0000-\u001f\u007f-\u009f\u{2028}\u{2029}]/u

type Assert<T extends true> = T
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

const Count = z.number().int().min(0)
const Percent = z.number().int().min(0).max(100)

function isPageText(value: string): boolean {
  return isWellFormedUnicode(value) && !value.includes('<') && !value.split(SECRET_MARKER).join('').includes('{')
}

function pageText(maxUnits: number) {
  return z.string().max(maxUnits).refine(isPageText, 'page text has no < and no { outside the secret mark')
}

function isDetailLine(value: string): boolean {
  return isWellFormedUnicode(value) && !LINE_BREAK.test(value) && /\S/.test(value)
}

const Detail = z.string().max(DETAIL_UNITS).refine(isDetailLine, 'a detail is one line of text')

const RefBase = z
  .number()
  .int()
  .min(0)
  .max(MAX_REF - DOCUMENT_REF_SPAN)
  .refine((value) => value % DOCUMENT_REF_SPAN === 0, 'ref_base is a multiple of 10000000')

const LayerKindSchema = z.enum(['bottom_sheet', 'modal', 'banner', 'app_wall', 'overlay'])
const FrameClassSchema = z.enum(['payment', 'login', 'challenge', 'other'])

type LayerKindMatchesContract = Assert<Same<z.infer<typeof LayerKindSchema>, LayerKind>>
type FrameClassMatchesContract = Assert<Same<z.infer<typeof FrameClassSchema>, FrameClass>>

const Flag = z.literal(true).optional()

const ElementAttributes = z.strictObject({
  checked: Flag,
  selected: Flag,
  disabled: Flag,
  required: Flag,
  expanded: Flag,
  collapsed: Flag,
  value: pageText(STATIC_TEXT_UNITS).optional(),
  field: FieldClass.optional(),
  pos: z.enum(['sticky_top', 'sticky_bottom', 'fixed']).optional(),
  options: Count.optional(),
})

const ElementOption = z.strictObject({ text: pageText(LABEL_UNITS), selected: z.boolean() })

const ElementItem = z
  .strictObject({
    kind: z.literal('element'),
    fresh: z.boolean(),
    ref: Ref,
    role: Role.exclude(['option']),
    name: pageText(LABEL_UNITS),
    attrs: ElementAttributes,
    options: z.array(ElementOption).max(MAX_COMBOBOX_OPTIONS),
  })
  .superRefine((item, ctx) => {
    if (item.options.length > 0 && item.role !== 'combobox') {
      ctx.addIssue({ code: 'custom', message: 'only a combobox has options', path: ['options'] })
    }
    const { field, value } = item.attrs
    if (field !== undefined && SECRET_FIELD_CLASSES.includes(field) && value !== undefined && value !== '' && value !== SECRET_MARKER) {
      ctx.addIssue({ code: 'custom', message: 'the value of a secret field is masked', path: ['attrs', 'value'] })
    }
  })

export const ObservationItemPart = z.discriminatedUnion('kind', [
  ElementItem,
  z.strictObject({ kind: z.literal('heading'), level: z.number().int().min(1).max(6), text: pageText(STATIC_TEXT_UNITS) }),
  z.strictObject({ kind: z.literal('text'), text: pageText(STATIC_TEXT_UNITS) }),
  z.strictObject({ kind: z.literal('img'), text: pageText(STATIC_TEXT_UNITS) }),
  z.strictObject({ kind: z.literal('list'), text: pageText(STATIC_TEXT_UNITS), items: Count, loaded: Count }),
])
export type ObservationItemPart = z.infer<typeof ObservationItemPart>

type ItemMatchesContract = Assert<Same<ObservationItemPart, ObservationItem>>

export const ViewPart = z
  .strictObject({
    screen: z.number().int().min(1),
    screens: z.number().int().min(1),
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    scrolled: Percent,
  })
  .refine((view) => view.screen <= view.screens, 'screen is above screens')
export type ViewPart = z.infer<typeof ViewPart>

export const BlockingLayerPart = z.strictObject({
  kind: LayerKindSchema,
  label: pageText(LABEL_UNITS),
  covers: Percent,
  items: z.array(ObservationItemPart).max(MAX_LAYER_ITEMS),
})
export type BlockingLayerPart = z.infer<typeof BlockingLayerPart>

export const ContentPart = z.union([
  z.strictObject({ items: z.array(ObservationItemPart), truncated: Count }),
  z.strictObject({ unavailable: z.literal('loading') }),
])
export type ContentPart = z.infer<typeof ContentPart>

export const OffscreenPart = z.strictObject({
  above: Count,
  below: Count,
  landmarks_below: z.array(pageText(LANDMARK_UNITS)).max(MAX_LANDMARKS).optional(),
})
export type OffscreenPart = z.infer<typeof OffscreenPart>

export const FramePart = z.strictObject({ origin: pageText(LABEL_UNITS), class: FrameClassSchema, covers: Percent })
export type FramePart = z.infer<typeof FramePart>

export const ObserveCall = z.strictObject({ ref_base: RefBase, payment_hosts: z.array(Hostname) })
export type ObserveCall = z.infer<typeof ObserveCall>

export const ObserveParts = z.strictObject({
  stage: Stage,
  view: ViewPart.optional(),
  blocking: z.array(BlockingLayerPart).max(MAX_LAYERS),
  content: ContentPart,
  offscreen: OffscreenPart.optional(),
  frames: z.array(FramePart).max(MAX_FRAMES).optional(),
  signals: Signals,
})
export type ObserveParts = z.infer<typeof ObserveParts>

export const ActBefore = z.strictObject({ href: z.string().min(1), cart_count: Signals.shape.cart_count, stage: Stage })
export type ActBefore = z.infer<typeof ActBefore>

export const ActRead = z
  .strictObject({ kind: ReadKind, lines: z.array(pageText(READ_LINE_UNITS)), truncated: Count })
  .refine((read) => read.lines.reduce((sum, line) => sum + line.length, 0) <= READ_BLOCK_UNITS, 'a read holds too many units')
export type ActRead = z.infer<typeof ActRead>

// `payment_hosts` lets act compute `before.stage` with the same payment rule as observe (ruling PB-19).
export const ActCall = z.strictObject({ index: z.literal([0, 1, 2, 3]), action: Action, ref_base: RefBase, payment_hosts: z.array(Hostname) })
export type ActCall = z.infer<typeof ActCall>

export const ActOutcome = z
  .strictObject({
    status: ActionStatus,
    reason: ActionReason.optional(),
    detail: Detail.optional(),
    ref_hint: Ref.optional(),
    read: ActRead.optional(),
    before: ActBefore.optional(),
  })
  .superRefine((outcome, ctx) => {
    const { status, reason } = outcome
    const allowed: readonly string[] = STATUS_REASONS[status]
    if (reason === undefined ? status !== 'ok' : !allowed.includes(reason)) {
      ctx.addIssue({ code: 'custom', message: 'the reason does not belong to the status', path: ['reason'] })
    }
    const hintRequired = status === 'ok' && reason === 're_resolved'
    const hintAllowed = hintRequired || (status === 'not_run' && reason === 'covered')
    if (hintRequired && outcome.ref_hint === undefined) {
      ctx.addIssue({ code: 'custom', message: 'a re_resolved result needs a ref_hint', path: ['ref_hint'] })
    }
    if (!hintAllowed && outcome.ref_hint !== undefined) {
      ctx.addIssue({ code: 'custom', message: 'only re_resolved and covered results carry a ref_hint', path: ['ref_hint'] })
    }
    if (outcome.read !== undefined && status !== 'ok') {
      ctx.addIssue({ code: 'custom', message: 'only an ok result carries a read', path: ['read'] })
    }
  })
export type ActOutcome = z.infer<typeof ActOutcome>

export const SettleCall = z.strictObject({
  action: Action,
  before: ActBefore.optional(),
  payment_hosts: z.array(Hostname),
  poll_ms: DurationMs.min(1),
  quiet_ms: DurationMs,
  cap_ms: DurationMs,
})
export type SettleCall = z.infer<typeof SettleCall>

export const SettleOutcome = z.strictObject({ result: z.enum(['ok', 'expect_failed', 'challenge']), ms: DurationMs, stage: Stage })
export type SettleOutcome = z.infer<typeof SettleOutcome>

export const LocateCall = z.strictObject({ action: Action, ref_base: RefBase })
export type LocateCall = z.infer<typeof LocateCall>

export const LocateOutcome = z.union([
  z.strictObject({
    rect: z.strictObject({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }),
  }),
  z.strictObject({ reason: z.enum(['ref_unknown', 'selector_none', 'point_outside', 'hidden']) }),
])
export type LocateOutcome = z.infer<typeof LocateOutcome>
