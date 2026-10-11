import type { FieldClass, NativeAction } from '../../agent-contracts'
import type { RefRegistry } from '../refs'
import { normalizeWhiteSpace } from '../text'
import { actionable, resolveTarget, TEXT_INPUT_TYPES, type Done, type Prepared, type Ready } from './targets'
import { nextFrame } from './wait'

type InputAction = Extract<NativeAction, { type: 'input_text' }>
type SelectAction = Extract<NativeAction, { type: 'select_option' }>
type Field = HTMLInputElement | HTMLTextAreaElement

export const REFUSED_FIELDS: ReadonlySet<FieldClass> = new Set<FieldClass>(['password', 'otp', 'card', 'cvv', 'upi_pin', 'pan', 'aadhaar', 'search'])

const VALUE_REVERTED: Done = { status: 'no_effect', reason: 'no_change', detail: 'value_reverted' }

export async function prepareInput(action: InputAction, registry: RefRegistry): Promise<Prepared> {
  const resolved = resolveTarget(action, registry)
  if ('reason' in resolved) return { status: 'not_run', reason: resolved.reason }
  const field = resolved.element
  if (!isEditable(field)) return { status: 'not_run', reason: 'not_editable' }
  const fieldClass = fieldClassOf(field)
  if (fieldClass !== undefined && REFUSED_FIELDS.has(fieldClass)) return { status: 'not_run', reason: 'field_not_allowed' }
  const ready = await actionable(field, action, registry)
  if ('status' in ready) return ready
  return { run: () => typeInto(field, action.text, ready) }
}

export async function prepareSelect(action: SelectAction, registry: RefRegistry): Promise<Prepared> {
  const resolved = resolveTarget(action, registry)
  if ('reason' in resolved) return { status: 'not_run', reason: resolved.reason }
  const select = resolved.element
  if (!(select instanceof HTMLSelectElement)) return { status: 'not_run', reason: 'not_select' }
  const wanted = normalizeWhiteSpace(action.option_text).toLowerCase()
  const option = Array.from(select.options).find((candidate) => normalizeWhiteSpace(candidate.text).toLowerCase() === wanted)
  if (option === undefined) return { status: 'not_run', reason: 'option_missing' }
  if (option.disabled) return { status: 'not_run', reason: 'disabled' }
  const ready = await actionable(select, action, registry)
  if ('status' in ready) return ready
  return { run: () => choose(select, option, ready) }
}

function fieldClassOf(_field: Field): FieldClass | undefined {
  return undefined
}

function isEditable(element: Element): element is Field {
  if (element instanceof HTMLTextAreaElement) return !element.readOnly
  return element instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(element.type) && !element.readOnly
}

async function typeInto(field: Field, text: string, ready: Ready): Promise<Done> {
  field.focus({ preventScroll: true })
  setNativeValue(field, text)
  field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }))
  field.dispatchEvent(new Event('change', { bubbles: true }))
  await nextFrame()
  if (!holds(field.value, text)) {
    field.focus({ preventScroll: true })
    field.select()
    document.execCommand('insertText', false, text)
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await nextFrame()
  }
  if (!holds(field.value, text)) return VALUE_REVERTED
  return ready.offscreen ? { status: 'ok', detail: 'offscreen_target' } : { status: 'ok' }
}

function setNativeValue(field: Field, text: string): void {
  const prototype = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set
  if (setter === undefined) field.value = text
  else setter.call(field, text)
}

function holds(value: string, text: string): boolean {
  return comparable(value).includes(comparable(text))
}

function comparable(value: string): string {
  return value.replace(/[\s().\-/]/g, '').toLowerCase()
}

async function choose(select: HTMLSelectElement, option: HTMLOptionElement, ready: Ready): Promise<Done> {
  option.selected = true
  select.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await nextFrame()
  if (!option.selected) return VALUE_REVERTED
  return ready.offscreen ? { status: 'ok', detail: 'offscreen_target' } : { status: 'ok' }
}
