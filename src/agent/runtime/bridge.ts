import { z } from 'zod/v4'
import {
  ActionReason,
  ActionResult,
  DurationMs,
  FieldClass,
  Hostname,
  isWellFormedUnicode,
  NativeAction,
  READ_BLOCK_UNITS,
  READ_LINE_UNITS,
  ReadKind,
  Ref,
  Role,
  SECRET_FIELD_CLASSES,
  SECRET_MARKER,
  Signals,
  Stage,
  STATUS_REASONS,
  type ActionStatus,
  type ElementPosition,
  type FrameClass,
  type LayerKind,
  type ObservationAttributes,
  type ObservationItem,
} from '../agent-contracts'

import { CHORE_FACTS } from './chore-facts'
import { DOCUMENT_REF_SPAN } from './refs'
import { LABEL_UNITS, LANDMARK_UNITS, MAX_FRAMES, MAX_LANDMARKS, MAX_LAYER_ITEMS, MAX_LAYERS, MAX_OPTIONS, TEXT_UNITS } from './text'

export const BRIDGE_VERSION = 1

export { Signals }

type Members<T extends string> = { [K in T]: K }

const Count = z.number().int().min(0)
const Percent = z.number().int().min(0).max(100)
const RefBase = z.number().int().min(0).multipleOf(DOCUMENT_REF_SPAN)

function pageText(maxUnits: number) {
  return z
    .string()
    .max(maxUnits)
    .refine(isWellFormedUnicode, 'Page text must be well-formed Unicode.')
    .refine((value) => !value.includes('<') && !value.split(SECRET_MARKER).join('').includes('{'), 'Page text must have no raw < and no { outside the secret marker.')
}

function hidesSecretValue({ field, value }: ObservationAttributes): boolean {
  return field === undefined || !SECRET_FIELD_CLASSES.includes(field) || value === undefined || value === '' || value === SECRET_MARKER
}

const Attributes = z
  .strictObject({
    checked: z.literal(true).optional(),
    selected: z.literal(true).optional(),
    disabled: z.literal(true).optional(),
    required: z.literal(true).optional(),
    expanded: z.literal(true).optional(),
    collapsed: z.literal(true).optional(),
    value: pageText(TEXT_UNITS).optional(),
    field: FieldClass.optional(),
    pos: z.enum({ sticky_top: 'sticky_top', sticky_bottom: 'sticky_bottom', fixed: 'fixed' } satisfies Members<ElementPosition>).optional(),
    options: Count.optional(),
  })
  .refine(hidesSecretValue, 'A secret field must show no value other than the secret marker.')

const Item: z.ZodType<ObservationItem> = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('element'),
    fresh: z.boolean(),
    ref: Ref,
    role: Role.exclude(['option']),
    name: pageText(LABEL_UNITS),
    attrs: Attributes,
    options: z.array(z.strictObject({ text: pageText(LABEL_UNITS), selected: z.boolean() })).max(MAX_OPTIONS),
  }),
  z.strictObject({ kind: z.literal('heading'), level: z.number().int().min(1).max(6), text: pageText(TEXT_UNITS) }),
  z.strictObject({ kind: z.literal('text'), text: pageText(TEXT_UNITS) }),
  z.strictObject({ kind: z.literal('img'), text: pageText(TEXT_UNITS) }),
  z.strictObject({ kind: z.literal('list'), text: pageText(TEXT_UNITS), items: Count, loaded: Count }),
])

const View = z
  .strictObject({ screen: z.number().int().min(1), screens: z.number().int().min(1), width: z.number().int().min(1), height: z.number().int().min(1), scrolled: Percent })
  .refine((view) => view.screen <= view.screens, 'The screen must not come after the last screen.')

const Layer = z.strictObject({
  kind: z.enum({ bottom_sheet: 'bottom_sheet', modal: 'modal', banner: 'banner', app_wall: 'app_wall', overlay: 'overlay' } satisfies Members<LayerKind>),
  label: pageText(LABEL_UNITS),
  covers: Percent,
  items: z.array(Item).max(MAX_LAYER_ITEMS),
})

const Frame = z.strictObject({
  origin: pageText(LABEL_UNITS),
  class: z.enum({ payment: 'payment', login: 'login', challenge: 'challenge', other: 'other' } satisfies Members<FrameClass>),
  covers: Percent,
})

export const ObserveCall = z.strictObject({ ref_base: RefBase, payment_hosts: z.array(Hostname) })
export type ObserveCall = z.infer<typeof ObserveCall>

export const ObserveParts = z.strictObject({
  stage: Stage,
  view: View.optional(),
  blocking: z.array(Layer).max(MAX_LAYERS),
  content: z.union([z.strictObject({ items: z.array(Item), truncated: Count }), z.strictObject({ unavailable: z.literal('loading') })]),
  offscreen: z.strictObject({ above: Count, below: Count, landmarks_below: z.array(pageText(LANDMARK_UNITS)).max(MAX_LANDMARKS).optional() }).optional(),
  frames: z.array(Frame).max(MAX_FRAMES).optional(),
  signals: Signals,
})
export type ObserveParts = z.infer<typeof ObserveParts>

export const ActBefore = z.strictObject({ href: z.string(), cart_count: Signals.shape.cart_count, stage: Stage })
export type ActBefore = z.infer<typeof ActBefore>

export const ActRead = z
  .strictObject({ kind: ReadKind, lines: z.array(pageText(READ_LINE_UNITS)), truncated: Count })
  .refine((read) => read.lines.reduce((units, line) => units + line.length, 0) <= READ_BLOCK_UNITS, `A read must hold at most ${READ_BLOCK_UNITS} units.`)
export type ActRead = z.infer<typeof ActRead>

export const ActCall = z.strictObject({ index: z.literal([0, 1, 2, 3]), action: NativeAction, ref_base: RefBase, start_id: z.string().min(1), not_after: z.number().int() })
export type ActCall = z.infer<typeof ActCall>

const notReadFields = { detail: ActionResult.shape.detail, before: ActBefore.optional() }
const okFields = { ...notReadFields, read: ActRead.optional() }

function failure<S extends Exclude<ActionStatus, 'ok' | 'not_run'>>(status: S) {
  return z.strictObject({ status: z.literal(status), reason: z.enum(STATUS_REASONS[status]), ...notReadFields })
}

export const ActOutcome = z.union([
  z.strictObject({ status: z.literal('ok'), ...okFields }),
  z.strictObject({ status: z.literal('ok'), reason: ActionReason.extract(['re_resolved']), ref_hint: Ref, ...okFields }),
  z.strictObject({ status: z.literal('not_run'), reason: ActionReason.extract(['covered']), ref_hint: Ref.optional(), ...notReadFields }),
  z.strictObject({ status: z.literal('not_run'), reason: z.enum(STATUS_REASONS.not_run).exclude(['covered']), ...notReadFields }),
  failure('no_effect'),
  failure('timeout'),
  failure('outcome_unknown'),
  failure('commit_blocked'),
  failure('scope_blocked'),
  failure('refused_user_control'),
  failure('aborted'),
])
export type ActOutcome = z.infer<typeof ActOutcome>

export const SettleCall = z.strictObject({ action: NativeAction, before: ActBefore.optional(), poll_ms: DurationMs, quiet_ms: DurationMs, cap_ms: DurationMs })
export type SettleCall = z.infer<typeof SettleCall>

export const SettleOutcome = z.strictObject({ result: z.enum(['ok', 'expect_failed', 'challenge']), ms: DurationMs, stage: Stage })
export type SettleOutcome = z.infer<typeof SettleOutcome>

export const LocateCall = z.strictObject({ action: NativeAction, ref_base: RefBase })
export type LocateCall = z.infer<typeof LocateCall>

export const LocateOutcome = z.union([
  z.strictObject({ rect: z.strictObject({ x: z.number(), y: z.number(), width: z.number().min(0), height: z.number().min(0) }) }),
  z.strictObject({ reason: ActionReason.extract(['ref_unknown', 'ref_stale', 'selector_none', 'point_outside', 'hidden']) }),
])
export type LocateOutcome = z.infer<typeof LocateOutcome>

export const ChoreCall = z.strictObject({ payment_hosts: z.array(Hostname) })
export type ChoreCall = z.infer<typeof ChoreCall>

export const ChoreFactsReply = z.record(z.enum(CHORE_FACTS), z.boolean())
export type ChoreFactsReply = z.infer<typeof ChoreFactsReply>

export const ProbeCall = z.strictObject({ payment_hosts: z.array(Hostname) })
export type ProbeCall = z.infer<typeof ProbeCall>

export const ProbeReply = z.strictObject({ stage: Stage, secret_focused: z.boolean(), href: z.string() })
export type ProbeReply = z.infer<typeof ProbeReply>
