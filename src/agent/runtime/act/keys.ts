import type { KeyName, NativeAction } from '../../agent-contracts'
import type { RefRegistry } from '../refs'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { actionable, FOCUSABLE, resolveTarget, targetOf, type Done, type Prepared } from './targets'

type KeyAction = Extract<NativeAction, { type: 'press_key' }>
type Key = { key: string; code: string; keyCode: number; press: (element: Element) => void }

const PAGE_SCREEN = 0.9

const KEYS: Record<KeyName, Key> = {
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13, press: enter },
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9, press: focusNext },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27, press: () => {} },
  Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8, press: (element) => edit(element, 'delete') },
  Delete: { key: 'Delete', code: 'Delete', keyCode: 46, press: (element) => edit(element, 'forwardDelete') },
  Space: { key: ' ', code: 'Space', keyCode: 32, press: (element) => activate(element) },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38, press: (element) => stepSelect(element, -1) },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, press: (element) => stepSelect(element, 1) },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37, press: (element) => stepSelect(element, -1) },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, press: (element) => stepSelect(element, 1) },
  Home: { key: 'Home', code: 'Home', keyCode: 36, press: () => window.scrollTo({ top: 0, behavior: 'instant' }) },
  End: { key: 'End', code: 'End', keyCode: 35, press: () => window.scrollTo({ top: pageHeight(), behavior: 'instant' }) },
  PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33, press: () => window.scrollBy({ top: -PAGE_SCREEN * window.innerHeight, behavior: 'instant' }) },
  PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34, press: () => window.scrollBy({ top: PAGE_SCREEN * window.innerHeight, behavior: 'instant' }) },
}

export async function prepareKey(action: KeyAction, registry: RefRegistry): Promise<Prepared> {
  if (targetOf(action) === undefined) return { run: async () => press(KEYS[action.key], document.activeElement ?? document.documentElement) }
  const resolved = resolveTarget(action, registry)
  if ('reason' in resolved) return { status: 'not_run', reason: resolved.reason }
  const ready = await actionable(resolved.element, action, registry)
  if ('status' in ready) return ready
  return {
    run: async () => {
      if (ready.element instanceof HTMLElement) ready.element.focus({ preventScroll: true })
      return press(KEYS[action.key], ready.element)
    },
  }
}

function press(key: Key, element: Element): Done {
  const init: KeyboardEventInit = { key: key.key, code: key.code, keyCode: key.keyCode, which: key.keyCode, bubbles: true, cancelable: true, composed: true, view: window }
  const proceeded = element.dispatchEvent(new KeyboardEvent('keydown', init))
  element.dispatchEvent(new KeyboardEvent('keyup', init))
  if (proceeded) key.press(element)
  return { status: 'ok' }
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

function edit(element: Element, command: 'delete' | 'forwardDelete'): void {
  const editable = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || (element instanceof HTMLElement && element.isContentEditable)
  if (editable && element === document.activeElement) document.execCommand(command)
}

function stepSelect(element: Element, delta: 1 | -1): void {
  if (!(element instanceof HTMLSelectElement)) return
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

function pageHeight(): number {
  return (document.scrollingElement ?? document.documentElement).scrollHeight
}
