import type { ActOutcome } from '../bridge'
import { fieldClassOf, isSecretField } from '../reader/fields'
import { retarget, selectText } from '../vendor/playwright/injected/actionability'
import { getAriaDisabled } from '../vendor/playwright/injected/roleUtils'
import { normalizeWhiteSpace } from '../vendor/playwright/isomorphic/stringUtils'
import { sleep } from './wait'

type TextField = HTMLInputElement | HTMLTextAreaElement

// Playwright `fill` accepts these input types (injectedScript.ts, kInputTypesToTypeInto and kInputTypesToSetValue).
const TYPED_INPUTS: ReadonlySet<string> = new Set(['', 'email', 'number', 'password', 'search', 'tel', 'text', 'url'])
const VALUE_INPUTS: ReadonlySet<string> = new Set(['color', 'date', 'time', 'datetime-local', 'month', 'range', 'week'])

/** The element that takes the text: an input, a text area or an editable element, also through its label. */
export function editableOf(element: Element): TextField | HTMLElement | undefined {
  const target = retarget(element, 'follow-label')
  if (target instanceof HTMLInputElement) return TYPED_INPUTS.has(target.type) || VALUE_INPUTS.has(target.type) ? target : undefined
  if (target instanceof HTMLTextAreaElement) return target
  return target instanceof HTMLElement && target.isContentEditable ? target : undefined
}

/**
 * The value setter of the element class, not of the element. React keeps its own value tracker on the element, so a
 * value set past the tracker makes React see the change at the next input event.
 */
export function setNativeValue(field: TextField, value: string): void {
  const prototype = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set
  if (setter === undefined) field.value = value
  else setter.call(field, value)
}

export function fireInput(element: Element, inputType: string, data: string | null): void {
  element.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType, data }))
}

function fireChange(element: Element): void {
  element.dispatchEvent(new Event('change', { bubbles: true }))
}

function currentText(field: TextField | HTMLElement): string {
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : normalizeWhiteSpace(field.textContent ?? '')
}

// Page code can put a value back in a task after the event, so the check waits one task.
async function stays(field: TextField | HTMLElement, text: string): Promise<boolean> {
  await sleep(0)
  return currentText(field) === text
}

/** A secret field and a search field never get text (spec 5.4). */
export function refusesText(field: Element): boolean {
  const fieldClass = fieldClassOf(field)
  return isSecretField(fieldClass) || fieldClass === 'search'
}

/**
 * `input_text` (spec 5.6): focus, the native value setter, then `input` and `change`. When the value does not stay,
 * `execCommand('insertText')`. The caller checks `refusesText` before anything moves.
 */
export async function inputText(field: TextField | HTMLElement, text: string): Promise<ActOutcome> {
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    field.focus({ preventScroll: true })
    setNativeValue(field, text)
    fireInput(field, 'insertText', text)
    fireChange(field)
    if (await stays(field, text)) return { status: 'ok' }
  }
  selectText(field)
  document.execCommand('insertText', false, text)
  fireChange(field)
  if (await stays(field, text)) return { status: 'ok' }
  return { status: 'no_effect', reason: 'no_change', detail: 'value_reverted' }
}

function optionEnabled(option: HTMLOptionElement): boolean {
  return !getAriaDisabled(option)
}

/** The native select of the element, also through its label. */
export function selectOf(element: Element): HTMLSelectElement | undefined {
  const select = retarget(element, 'follow-label')
  return select instanceof HTMLSelectElement ? select : undefined
}

/** A select of a secret class (a card expiry) never gets a choice (spec 5.4, ruling PB-24). */
export function isSecretSelect(select: HTMLSelectElement): boolean {
  return isSecretField(fieldClassOf(select))
}

/** `select_option` (spec 5.6): the option whose visible text is `option_text`, then `input` and `change`. */
export function selectOption(select: HTMLSelectElement, optionText: string): ActOutcome {
  const wanted = normalizeWhiteSpace(optionText)
  const options = Array.from(select.options).filter(optionEnabled)
  const option =
    options.find((candidate) => normalizeWhiteSpace(candidate.label) === wanted) ??
    options.find((candidate) => normalizeWhiteSpace(candidate.label).toLowerCase() === wanted.toLowerCase())
  if (option === undefined) return { status: 'not_run', reason: 'option_missing' }
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex')?.set
  if (setter === undefined) select.selectedIndex = option.index
  else setter.call(select, option.index)
  select.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  fireChange(select)
  return { status: 'ok' }
}
