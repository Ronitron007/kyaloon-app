import type { KeyName, NativeAction } from '../../agent-contracts'
import { isSecretField } from '../reader/fields'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { scrollBy, scrollToEdge } from './scroll'
import { actionable, FOCUSABLE, resolveTarget, targetOf, type Done, type NotRun, type Prepared } from './targets'

type KeyAction = Extract<NativeAction, { type: 'press_key' }>
/** `press` runs the default action of the key. A key that scrolls says whether anything moved. */
type Key = { key: string; code: string; keyCode: number; press: (element: Element) => void | Promise<boolean>; changesValue?: (element: Element) => boolean }

const FIELD_NOT_ALLOWED: NotRun = { status: 'not_run', reason: 'field_not_allowed' }

const KEYS: Record<KeyName, Key> = {
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13, press: enter },
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9, press: focusNext },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27, press: () => {} },
  Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8, press: (element) => edit(element, 'delete'), changesValue: isEditable },
  Delete: { key: 'Delete', code: 'Delete', keyCode: 46, press: (element) => edit(element, 'forwardDelete'), changesValue: isEditable },
  Space: { key: ' ', code: 'Space', keyCode: 32, press: (element) => activate(element) },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38, press: (element) => stepSelect(element, -1), changesValue: isSelect },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, press: (element) => stepSelect(element, 1), changesValue: isSelect },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37, press: (element) => stepSelect(element, -1), changesValue: isSelect },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, press: (element) => stepSelect(element, 1), changesValue: isSelect },
  Home: { key: 'Home', code: 'Home', keyCode: 36, press: () => scrollToEdge('up') },
  End: { key: 'End', code: 'End', keyCode: 35, press: () => scrollToEdge('down') },
  PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33, press: () => scrollBy('up', 1) },
  PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34, press: () => scrollBy('down', 1) },
}

export async function prepareKey(action: KeyAction): Promise<Prepared> {
  const key = KEYS[action.key]
  if (targetOf(action) === undefined) {
    const focused = document.activeElement ?? document.documentElement
    if (refuses(key, focused)) return FIELD_NOT_ALLOWED
    return { run: async () => press(key, focused) }
  }
  const resolved = resolveTarget(action)
  if ('status' in resolved) return resolved
  if (refuses(key, resolved.element)) return FIELD_NOT_ALLOWED
  const ready = await actionable(resolved.element, action)
  if ('status' in ready) return ready
  return {
    run: async () => {
      if (ready.element instanceof HTMLElement) ready.element.focus({ preventScroll: true })
      return press(key, ready.element)
    },
  }
}

function refuses(key: Key, element: Element): boolean {
  return key.changesValue?.(element) === true && isSecretField(element)
}

async function press(key: Key, element: Element): Promise<Done> {
  const init: KeyboardEventInit = { key: key.key, code: key.code, keyCode: key.keyCode, which: key.keyCode, bubbles: true, cancelable: true, composed: true, view: window }
  const proceeded = element.dispatchEvent(new KeyboardEvent('keydown', init))
  element.dispatchEvent(new KeyboardEvent('keyup', init))
  if (!proceeded) return { status: 'ok' }
  const moved = await key.press(element)
  return moved === false ? { status: 'no_effect', reason: 'no_change' } : { status: 'ok' }
}

function isButtonOrLink(element: Element): element is HTMLElement {
  if (element instanceof HTMLButtonElement || (element instanceof HTMLAnchorElement && element.hasAttribute('href'))) return true
  if (element instanceof HTMLInputElement) return ['button', 'submit', 'reset', 'image', 'checkbox', 'radio'].includes(element.type)
  const role = element.getAttribute('role')
  return element instanceof HTMLElement && (role === 'button' || role === 'link')
}

function enter(element: Element): void {
  if (isButtonOrLink(element)) element.click()
  else if (element instanceof HTMLInputElement) element.form?.requestSubmit()
}

function activate(element: Element): void {
  if (isButtonOrLink(element)) element.click()
}

function isEditable(element: Element): boolean {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || (element instanceof HTMLElement && element.isContentEditable)
}

function isSelect(element: Element): element is HTMLSelectElement {
  return element instanceof HTMLSelectElement
}

function edit(element: Element, command: 'delete' | 'forwardDelete'): void {
  if (isEditable(element) && element === document.activeElement) document.execCommand(command)
}

function stepSelect(element: Element, delta: 1 | -1): void {
  if (!isSelect(element)) return
  let index = element.selectedIndex + delta
  while (element.options[index]?.disabled) index += delta
  const option = element.options[index]
  if (option === undefined) return
  option.selected = true
  element.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
}

function focusNext(from: Element): void {
  const order = tabOrder()
  const index = order.findIndex((element) => element === from)
  const next = index >= 0 ? order[index + 1] : order.find((element) => (from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)
  const target = next ?? order[0]
  target?.focus()
}

function tabOrder(): HTMLElement[] {
  const all = Array.from(document.querySelectorAll(FOCUSABLE)).filter((element): element is HTMLElement => element instanceof HTMLElement && element.tabIndex >= 0 && !element.matches(':disabled') && isElementVisible(element))
  return [...all.filter((element) => element.tabIndex > 0).sort((a, b) => a.tabIndex - b.tabIndex), ...all.filter((element) => element.tabIndex === 0)]
}
