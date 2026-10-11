import type { ObservationItemPart } from '../bridge'
import { LABEL_UNITS, LANDMARK_UNITS, TEXT_UNITS, pageString } from '../text'
import { ariaNodeElement } from '../vendor/playwright/injected/ariaSnapshot'
import { hasPointerCursor, type AriaNode } from '../vendor/playwright/isomorphic/ariaSnapshot'
import { normalizeWhiteSpace } from '../vendor/playwright/isomorphic/stringUtils'
import type { AriaRead } from './aria'

type ElementItem = Extract<ObservationItemPart, { kind: 'element' }>
type ElementRole = ElementItem['role']
type Mode = 'page' | 'control'

export type ElementDraft = Omit<ElementItem, 'fresh' | 'ref'>
export type ItemDraft = Exclude<ObservationItemPart, ElementItem> | ElementDraft

export interface Candidate {
  draft: ItemDraft
  element: Element
  hitTest: boolean
  landmark?: string
}

const CONTRACT_ROLES: readonly ElementRole[] = ['button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'switch', 'tab', 'menuitem', 'spinbutton', 'slider', 'img', 'generic']
const ROLE_ALIASES: ReadonlyMap<string, ElementRole> = new Map([
  ['searchbox', 'textbox'],
  ['menuitemcheckbox', 'menuitem'],
  ['menuitemradio', 'menuitem'],
])
const CONTROL_ROLES: ReadonlySet<string> = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem'])
const FIELD_ROLES: ReadonlySet<string> = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider'])
const PHRASING_ROLES: ReadonlySet<string> = new Set(['strong', 'emphasis', 'code', 'mark', 'deletion', 'insertion', 'subscript', 'superscript', 'time', 'term'])
const LAYER_ROLES: ReadonlySet<string> = new Set(['dialog', 'alertdialog'])
const MAX_OPTIONS = 20

function elementRole(role: string): ElementRole {
  return CONTRACT_ROLES.find((known) => known === role) ?? ROLE_ALIASES.get(role) ?? 'generic'
}

function isLeaf(node: AriaNode): boolean {
  return node.children.every((child) => typeof child === 'string')
}

function isTextual(node: AriaNode): boolean {
  return node.children.every((child) => typeof child === 'string' || (PHRASING_ROLES.has(child.role) && isTextual(child)))
}

function textOf(node: AriaNode): string {
  return normalizeWhiteSpace(node.children.map((child) => (typeof child === 'string' ? child : child.name || textOf(child))).join(' '))
}

function isField(node: AriaNode, element: Element): boolean {
  return FIELD_ROLES.has(node.role) || element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
}

function headingLevel(level: number | undefined): number {
  return level === undefined || level < 1 ? 2 : Math.min(level, 6)
}

function attributes(node: AriaNode, element: Element): ElementItem['attrs'] {
  const attrs: ElementItem['attrs'] = {}
  if (node.checked === true) attrs.checked = true
  if (node.selected === true) attrs.selected = true
  if (node.disabled === true) attrs.disabled = true
  if (element.hasAttribute('required') || element.getAttribute('aria-required') === 'true') attrs.required = true
  if (node.expanded === true) attrs.expanded = true
  if (node.expanded === false) attrs.collapsed = true
  if (element instanceof HTMLSelectElement && node.role === 'combobox') attrs.options = element.options.length
  return attrs
}

function options(node: AriaNode, element: Element): ElementItem['options'] {
  if (!(element instanceof HTMLSelectElement) || node.role !== 'combobox') return []
  return Array.from(element.options)
    .slice(0, MAX_OPTIONS)
    .map((option) => ({ text: pageString(option.label, LABEL_UNITS), selected: option.selected }))
}

export function toItem(draft: ItemDraft, ref: number | undefined, fresh: boolean): ObservationItemPart | undefined {
  if (draft.kind !== 'element') return draft
  if (ref === undefined) return draft.name === '' ? undefined : { kind: 'text', text: draft.name }
  return { ...draft, fresh, ref }
}

export function collectItems(read: AriaRead): Candidate[] {
  const candidates: Candidate[] = []
  const nameOf = (node: AriaNode) => read.names.get(node) || node.name

  const pushText = (raw: string, owner: AriaNode) => {
    const text = pageString(raw, TEXT_UNITS)
    if (text !== '') candidates.push({ draft: { kind: 'text', text }, element: ariaNodeElement(owner), hitTest: owner.receivesPointerEvents })
  }

  const pushElement = (node: AriaNode, name: string, at = candidates.length) => {
    const element = ariaNodeElement(node)
    const draft: ElementDraft = {
      kind: 'element',
      role: elementRole(node.role),
      name: pageString(name, LABEL_UNITS),
      attrs: attributes(node, element),
      options: options(node, element),
    }
    candidates.splice(at, 0, { draft, element, hitTest: true })
  }

  const visitChildren = (node: AriaNode, mode: Mode) => {
    for (const child of node.children) {
      if (typeof child === 'string') pushText(child, node)
      else visit(child, mode)
    }
  }

  const visitFieldChildren = (node: AriaNode, mode: Mode) => {
    for (const child of node.children) if (typeof child !== 'string' && child.role !== 'option') visit(child, mode)
  }

  const visitControlsOnly = (node: AriaNode) => {
    for (const child of node.children) {
      if (typeof child === 'string') continue
      if (CONTROL_ROLES.has(child.role) || isField(child, ariaNodeElement(child))) visit(child, 'page')
      else visitControlsOnly(child)
    }
  }

  const visitHeading = (node: AriaNode) => {
    const raw = nameOf(node) || textOf(node)
    const text = pageString(raw, TEXT_UNITS)
    if (text !== '') {
      const draft = { kind: 'heading' as const, level: headingLevel(node.level), text }
      candidates.push({ draft, element: ariaNodeElement(node), hitTest: node.receivesPointerEvents, landmark: pageString(raw, LANDMARK_UNITS) })
    }
    visitControlsOnly(node)
  }

  const visitImage = (node: AriaNode, mode: Mode) => {
    if (node.ref !== undefined && mode === 'page' && hasPointerCursor(node)) return pushElement(node, nameOf(node))
    const text = pageString(nameOf(node), TEXT_UNITS)
    if (text !== '') candidates.push({ draft: { kind: 'img', text }, element: ariaNodeElement(node), hitTest: node.receivesPointerEvents })
  }

  const visitContainer = (node: AriaNode) => {
    const start = candidates.length
    visitChildren(node, 'page')
    const name = nameOf(node)
    const hasElement = candidates.slice(start).some((candidate) => candidate.draft.kind === 'element')
    if (!LAYER_ROLES.has(node.role) && (name !== '' || (hasPointerCursor(node) && !hasElement))) pushElement(node, name, start)
  }

  const visit = (node: AriaNode, mode: Mode): void => {
    if (node.role === 'iframe') return
    if (node.role === 'heading') return visitHeading(node)
    if (node.role === 'img') return visitImage(node, mode)
    const marked = node.ref !== undefined
    if (isField(node, ariaNodeElement(node))) {
      if (marked) pushElement(node, nameOf(node))
      return visitFieldChildren(node, mode)
    }
    if (marked && CONTROL_ROLES.has(node.role)) {
      const name = normalizeWhiteSpace(nameOf(node) || textOf(node))
      pushElement(node, name)
      if (name !== '' && name.length <= LABEL_UNITS) visitControlsOnly(node)
      else visitChildren(node, 'control')
      return
    }
    if (isTextual(node)) {
      const text = textOf(node) || nameOf(node)
      const isTarget = node.role === 'generic' || hasPointerCursor(node)
      if (marked && mode === 'page' && isTarget) return pushElement(node, nameOf(node) || text)
      return pushText(text, node)
    }
    if (marked && mode === 'page') return visitContainer(node)
    visitChildren(node, mode)
  }

  for (const child of read.root.children) {
    if (typeof child === 'string') pushText(child, read.root)
    else visit(child, 'page')
  }
  return candidates
}
