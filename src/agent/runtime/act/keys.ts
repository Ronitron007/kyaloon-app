import type { KeyName } from '../../agent-contracts'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { getAriaDisabled } from '../vendor/playwright/injected/roleUtils'
import { scrollPage, scrollToEdge } from './scroll'
import { fireInput, setNativeValue } from './typing'

interface KeyFacts {
  key: string
  code: string
  keyCode: number
}

// The contract key `Space` is a `KeyboardEvent.code` name: its key value is " ". The other names are key values.
const KEYS: Readonly<Record<KeyName, KeyFacts>> = {
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  Delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
  Space: { key: ' ', code: 'Space', keyCode: 32 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  Home: { key: 'Home', code: 'Home', keyCode: 36 },
  End: { key: 'End', code: 'End', keyCode: 35 },
  PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
}

const TEXT_INPUTS: ReadonlySet<string> = new Set(['', 'email', 'number', 'password', 'search', 'tel', 'text', 'url'])
const BUTTON_INPUTS: ReadonlySet<string> = new Set(['button', 'submit', 'reset', 'image'])
const BUTTONS = 'button, a[href], [role="button"], [role="link"]'
const TABBABLE =
  'a[href], area[href], button, input, select, textarea, iframe, summary, [tabindex], [contenteditable]:not([contenteditable="false"]), audio[controls], video[controls]'

function isTextInput(element: Element): element is HTMLInputElement {
  return element instanceof HTMLInputElement && TEXT_INPUTS.has(element.type)
}

function isButton(element: Element): element is HTMLElement {
  if (element instanceof HTMLInputElement) return BUTTON_INPUTS.has(element.type)
  return element instanceof HTMLElement && element.matches(BUTTONS)
}

function isToggle(element: Element): element is HTMLInputElement {
  return element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')
}

/** The tab order: the elements with a positive tabindex first, then the others in document order. */
function tabOrder(): HTMLElement[] {
  const all = Array.from(document.querySelectorAll(TABBABLE)).filter(
    (element): element is HTMLElement =>
      element instanceof HTMLElement && element.tabIndex >= 0 && !getAriaDisabled(element) && !(element instanceof HTMLInputElement && element.type === 'hidden') && isElementVisible(element),
  )
  const positive = all.filter((element) => element.tabIndex > 0).sort((a, b) => a.tabIndex - b.tabIndex)
  return [...positive, ...all.filter((element) => element.tabIndex === 0)]
}

function moveFocus(from: Element): void {
  const order = tabOrder()
  const index = order.indexOf(from as HTMLElement)
  const next = index >= 0 ? order[index + 1] : order.find((element) => from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)
  next?.focus()
}

// Enter in a form field submits the form, as the implicit submission of a browser does: with its first submit button
// as the submitter, and no submission when that button is disabled.
function submitForm(field: HTMLInputElement): void {
  const form = field.form
  if (form === null) return
  const submitter = Array.from(form.elements).find(
    (element): element is HTMLButtonElement | HTMLInputElement =>
      (element instanceof HTMLButtonElement && element.type === 'submit') || (element instanceof HTMLInputElement && (element.type === 'submit' || element.type === 'image')),
  )
  if (submitter === undefined) form.requestSubmit()
  else if (!submitter.disabled) form.requestSubmit(submitter)
}

function deleteText(field: HTMLInputElement | HTMLTextAreaElement, forward: boolean): void {
  const value = field.value
  let start = field.selectionStart ?? value.length
  let end = field.selectionEnd ?? value.length
  if (start === end) {
    if (forward) end = Math.min(value.length, end + 1)
    else start = Math.max(0, start - 1)
  }
  if (start === end) return
  setNativeValue(field, value.slice(0, start) + value.slice(end))
  try {
    field.setSelectionRange(start, start)
  } catch {
    // Some input types (email, number) have no selection.
  }
  fireInput(field, forward ? 'deleteContentForward' : 'deleteContentBackward', null)
}

function stepSelect(select: HTMLSelectElement, step: 1 | -1): void {
  const options = Array.from(select.options)
  for (let index = select.selectedIndex + step; index >= 0 && index < options.length; index += step) {
    const option = options[index]
    if (option === undefined || getAriaDisabled(option)) continue
    select.selectedIndex = index
    select.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    select.dispatchEvent(new Event('change', { bubbles: true }))
    return
  }
}

/** The default action of a key (spec 5.6), after a keydown that the page did not cancel. */
function defaultAction(name: KeyName, element: Element): void {
  switch (name) {
    case 'Enter':
      if (isTextInput(element)) submitForm(element)
      else if (isButton(element)) element.click()
      return
    case 'Space':
      if (isButton(element) || isToggle(element)) element.click()
      return
    case 'Tab':
      moveFocus(element)
      return
    case 'Backspace':
    case 'Delete':
      if ((isTextInput(element) || element instanceof HTMLTextAreaElement) && !element.readOnly && !element.disabled) deleteText(element, name === 'Delete')
      return
    case 'ArrowUp':
    case 'ArrowDown':
      if (element instanceof HTMLSelectElement && !element.disabled) stepSelect(element, name === 'ArrowDown' ? 1 : -1)
      return
    case 'PageUp':
    case 'PageDown':
      scrollPage(name === 'PageDown' ? 'down' : 'up', 1)
      return
    case 'Home':
    case 'End':
      scrollToEdge(name === 'End' ? 'down' : 'up')
      return
    case 'Escape':
    case 'ArrowLeft':
    case 'ArrowRight':
      return
  }
}

/**
 * True when the default action of the key changes the value of the element: an arrow on a select, Backspace or Delete
 * in a text field or an editable element. On a secret field such a key does not run (ruling PB-26).
 */
export function changesValue(name: KeyName, element: Element): boolean {
  if (name === 'ArrowUp' || name === 'ArrowDown') return element instanceof HTMLSelectElement
  if (name === 'Backspace' || name === 'Delete') {
    return isTextInput(element) || element instanceof HTMLTextAreaElement || (element instanceof HTMLElement && element.isContentEditable)
  }
  return false
}

/** `press_key` (spec 5.6): `keydown` and `keyup` on the element, then the default action unless the page cancelled the keydown. */
export function pressKey(name: KeyName, element: Element): void {
  const facts = KEYS[name]
  const init: KeyboardEventInit = { ...facts, which: facts.keyCode, bubbles: true, cancelable: true, composed: true, view: window }
  const allowed = element.dispatchEvent(new KeyboardEvent('keydown', init))
  element.dispatchEvent(new KeyboardEvent('keyup', init))
  if (allowed) defaultAction(name, element)
}
