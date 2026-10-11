import type { ObservationItemPart } from '../bridge'
import { LABEL_UNITS, LANDMARK_UNITS, TEXT_UNITS, pageString } from '../text'
import { ariaNodeElement } from '../vendor/playwright/injected/ariaSnapshot'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { isElementHiddenForAria } from '../vendor/playwright/injected/roleUtils'
import { hasPointerCursor, type AriaNode } from '../vendor/playwright/isomorphic/ariaSnapshot'
import { normalizeWhiteSpace } from '../vendor/playwright/isomorphic/stringUtils'
import type { AriaRead } from './aria'
import { isSecretField, readFieldAttributes, type FieldAttributes } from './fields'
import { isDialog } from './layout'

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
  texts?: readonly Text[]
}

interface TextRun {
  text: string
  nodes: readonly Text[]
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
const CLASSED_ROLES: ReadonlySet<ElementRole> = new Set(['textbox', 'spinbutton', 'combobox'])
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

function textRuns(node: AriaNode): TextRun[] {
  const cuts = new Set(node.children.flatMap((child) => (typeof child === 'string' ? [] : [ariaNodeElement(child)])))
  const runs: Text[][] = [[]]
  const walk = (parent: Element | ShadowRoot, showsText: boolean) => {
    for (let child = parent.firstChild; child !== null; child = child.nextSibling) {
      if (child instanceof Text && showsText) runs[runs.length - 1]?.push(child)
      else if (child instanceof Element && cuts.has(child)) runs.push([])
      else if (child instanceof Element) walkElement(child)
    }
  }
  const walkElement = (element: Element) => {
    const showsText = !isElementHiddenForAria(element) || isElementVisible(element)
    walk(element, showsText)
    if (element.shadowRoot !== null) walk(element.shadowRoot, showsText)
  }
  walkElement(ariaNodeElement(node))
  return runs.map((nodes) => ({ text: normalizeWhiteSpace(nodes.map((text) => text.data).join('')), nodes })).filter((run) => run.text !== '')
}

function headingLevel(level: number | undefined): number {
  return level === undefined || level < 1 ? 2 : Math.min(level, 6)
}

function attributes(node: AriaNode, element: Element, field: FieldAttributes | undefined): ElementItem['attrs'] {
  const attrs: ElementItem['attrs'] = {}
  if (node.checked === true) attrs.checked = true
  if (node.selected === true) attrs.selected = true
  if (node.disabled === true) attrs.disabled = true
  if (element.hasAttribute('required') || element.getAttribute('aria-required') === 'true') attrs.required = true
  if (node.expanded === true) attrs.expanded = true
  if (node.expanded === false) attrs.collapsed = true
  if (element instanceof HTMLSelectElement && node.role === 'combobox' && !isSecretSelect(field)) attrs.options = element.options.length
  // The class and the masked value of a field are set here, inside the page, so a secret never leaves it.
  if (field !== undefined) Object.assign(attrs, field)
  return attrs
}

// A select of a secret class (a card expiry) sends no option list, because the selected flags would show the choice.
function isSecretSelect(field: FieldAttributes | undefined): boolean {
  return field !== undefined && isSecretField(field.field)
}

function options(node: AriaNode, element: Element, field: FieldAttributes | undefined): ElementItem['options'] {
  if (!(element instanceof HTMLSelectElement) || node.role !== 'combobox' || isSecretSelect(field)) return []
  return Array.from(element.options)
    .slice(0, MAX_OPTIONS)
    .map((option) => ({ text: pageString(option.label, LABEL_UNITS), selected: option.selected }))
}

export function toItem(draft: ItemDraft, ref: number | undefined, fresh: boolean): ObservationItemPart | undefined {
  if (draft.kind !== 'element') return draft
  if (ref === undefined) return draft.name === '' ? undefined : { kind: 'text', text: draft.name }
  return { ...draft, fresh, ref }
}

export function collectItems(read: AriaRead, layerRoots: ReadonlySet<Element>): Candidate[] {
  const candidates: Candidate[] = []
  const nameOf = (node: AriaNode) => read.names.get(node) || node.name
  const isLayerRoot = (node: AriaNode) => {
    const element = ariaNodeElement(node)
    return layerRoots.has(element) || isDialog(element)
  }

  const pushText = (raw: string, owner: AriaNode, texts?: readonly Text[]) => {
    const text = pageString(raw, TEXT_UNITS)
    if (text !== '') candidates.push({ draft: { kind: 'text', text }, element: ariaNodeElement(owner), hitTest: owner.receivesPointerEvents, texts })
  }

  const pushElement = (node: AriaNode, name: string, at = candidates.length) => {
    const element = ariaNodeElement(node)
    const role = elementRole(node.role)
    const field = CLASSED_ROLES.has(role) ? readFieldAttributes(element, name) : undefined
    const draft: ElementDraft = {
      kind: 'element',
      role,
      name: pageString(name, LABEL_UNITS),
      attrs: attributes(node, element, field),
      options: options(node, element, field),
    }
    candidates.splice(at, 0, { draft, element, hitTest: true })
  }

  const visitChildren = (node: AriaNode, mode: Mode) => {
    const runs = node.children.some((child) => typeof child === 'string') ? textRuns(node) : []
    let next = 0
    for (const child of node.children) {
      if (typeof child !== 'string') {
        visit(child, mode)
        continue
      }
      const run = runs.slice(next).find((candidate) => child.includes(candidate.text))
      if (run !== undefined) next = runs.indexOf(run) + 1
      pushText(child, node, run?.nodes)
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
    if (!isLayerRoot(node) && (name !== '' || (hasPointerCursor(node) && !hasElement))) pushElement(node, name, start)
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
      if (marked && mode === 'page' && isTarget && !isLayerRoot(node)) return pushElement(node, nameOf(node) || text)
      return pushText(text, node)
    }
    if (marked && mode === 'page') return visitContainer(node)
    visitChildren(node, mode)
  }

  visitChildren(read.root, 'page')
  return candidates
}
