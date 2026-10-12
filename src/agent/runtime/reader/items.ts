import type { FieldClass, ObservationAttributes, ObservationItem, ObservationOption, Role } from '../../agent-contracts'
import { isIconGlyph, LABEL_UNITS, MAX_OPTIONS, normalizeWhiteSpace, pageString, TEXT_UNITS } from '../text'
import { getAriaRole, getElementAccessibleNameText, isEditingHost } from '../vendor/playwright/injected/roleUtils'
import type { AriaNodeJSON, AriaTree } from './aria'
import { controlValue, fieldClassOf, maskValue, SECRET_FIELD_CLASSES } from './fields'

export type ElementRole = Exclude<Role, 'option'>
export type StaticItem = Exclude<ObservationItem, { kind: 'element' }>
export type Region = 'content' | 'layer' | 'bottom_bar'

export type Mapped =
  | { kind: 'element'; element: Element; role: ElementRole; name: string; attrs: ObservationAttributes; options: ObservationOption[]; consumed: boolean }
  | { kind: 'static'; item: StaticItem; consumed: boolean }

const INTERACTIVE: Partial<Record<AriaNodeJSON['role'], ElementRole>> = {
  button: 'button',
  link: 'link',
  textbox: 'textbox',
  searchbox: 'textbox',
  checkbox: 'checkbox',
  radio: 'radio',
  combobox: 'combobox',
  switch: 'switch',
  tab: 'tab',
  menuitem: 'menuitem',
  menuitemcheckbox: 'menuitem',
  menuitemradio: 'menuitem',
  spinbutton: 'spinbutton',
  slider: 'slider',
  option: 'generic',
}

const FORM_ROLES = new Set<string>(['textbox', 'searchbox', 'spinbutton', 'combobox'])
const DIGIT_RUNS = /\p{Nd}+/gu
const INLINE_ROLES = new Set<string>(['strong', 'emphasis', 'code', 'mark', 'superscript', 'subscript', 'time', 'term', 'insertion', 'deletion'])

export function mapNode(node: AriaNodeJSON, tree: AriaTree, region: Region): Mapped | undefined {
  if (node.role === 'iframe') return undefined
  const element = tree.elementOf(node)
  const role = elementRole(node, element)
  if (role !== undefined && element !== undefined) {
    // A field node shows its own name and its masked value, never its subtree. An editing host is a field whatever role the page gives it.
    const isFieldNode = FORM_ROLES.has(node.role) || isEditingHost(element)
    const name = isFieldNode ? node.name || node.placeholder || '' : node.name || subtreeText(node)
    const consumed = isFieldNode || consumesSubtree(node, tree)
    const field = isFieldNode ? fieldClassOf(element) : undefined
    return { kind: 'element', element, role, name: pageString(name, LABEL_UNITS), attrs: attributes(node, element, field), options: optionsOf(element, field), consumed }
  }
  if (node.role === 'heading') {
    const consumed = consumesSubtree(node, tree)
    const text = node.name || (consumed ? subtreeText(node) : '')
    return text ? { kind: 'static', item: { kind: 'heading', level: headingLevel(node), text: pageString(text, TEXT_UNITS) }, consumed } : undefined
  }
  if (node.role === 'img') {
    if (!node.name) return undefined
    if (region !== 'content' && element !== undefined) {
      return { kind: 'element', element, role: 'img', name: pageString(node.name, LABEL_UNITS), attrs: attributes(node, element, undefined), options: [], consumed: true }
    }
    return { kind: 'static', item: { kind: 'img', text: pageString(node.name, TEXT_UNITS) }, consumed: true }
  }
  if (FORM_ROLES.has(node.role)) return undefined
  const run = inlineRun(node)
  const text = node.text ?? run ?? (node.children ? undefined : node.name)
  if (!text) return undefined
  if (region !== 'content' && element !== undefined && (node.children === undefined || run !== undefined)) {
    const name = pageString(text, LABEL_UNITS)
    if (name && !(region === 'bottom_bar' && isIconGlyph(text))) return { kind: 'element', element, role: 'generic', name, attrs: attributes(node, element, undefined), options: [], consumed: true }
  }
  return textItem(text)
}

export function identityOf(element: Element): string {
  const name = getElementAccessibleNameText(element, false) || (element instanceof HTMLElement ? element.innerText : (element.textContent ?? ''))
  return `${getAriaRole(element) ?? 'generic'} ${pageString(normalizeWhiteSpace(name).replace(DIGIT_RUNS, '#'), LABEL_UNITS)}`
}

export function isControl(node: AriaNodeJSON, element: Element): boolean {
  return elementRole(node, element) !== undefined
}

export function isFormNode(node: AriaNodeJSON): boolean {
  return FORM_ROLES.has(node.role)
}

export function textItem(text: string): Mapped | undefined {
  if (isIconGlyph(text)) return undefined
  return { kind: 'static', item: { kind: 'text', text: pageString(text, TEXT_UNITS) }, consumed: true }
}

export function subtreeText(node: AriaNodeJSON): string {
  const parts: string[] = []
  const collect = (child: AriaNodeJSON | string): void => {
    if (typeof child === 'string') {
      parts.push(child)
      return
    }
    if (child.name) parts.push(child.name)
    if (FORM_ROLES.has(child.role)) return
    if (child.text !== undefined) parts.push(child.text)
    child.children?.forEach(collect)
  }
  if (node.text !== undefined) parts.push(node.text)
  node.children?.forEach(collect)
  return joinRun(parts)
}

function elementRole(node: AriaNodeJSON, element: Element | undefined): ElementRole | undefined {
  const interactive = INTERACTIVE[node.role]
  if (interactive !== undefined) return interactive
  if (node.cursor === 'pointer' || (element !== undefined && hasClickMarker(element))) return node.role === 'img' ? 'img' : 'generic'
  return undefined
}

function hasClickMarker(element: Element): boolean {
  if (element.hasAttribute('onclick')) return true
  const tabindex = element.getAttribute('tabindex')
  return tabindex !== null && Number(tabindex) >= 0
}

function consumesSubtree(node: AriaNodeJSON, tree: AriaTree): boolean {
  if (hasActionableBelow(node, tree)) return false
  return node.children === undefined || !node.name || subtreeText(node) === node.name
}

function hasActionableBelow(node: AriaNodeJSON, tree: AriaTree): boolean {
  return (node.children ?? []).some((child) => typeof child !== 'string' && (elementRole(child, tree.elementOf(child)) !== undefined || hasActionableBelow(child, tree)))
}

function inlineRun(node: AriaNodeJSON): string | undefined {
  const children = node.children
  if (!children || !children.some((child) => typeof child === 'string')) return undefined
  const parts: string[] = []
  for (const child of children) {
    if (typeof child === 'string') parts.push(child)
    else if (INLINE_ROLES.has(child.role) && child.children === undefined) parts.push(child.text ?? child.name ?? '')
    else return undefined
  }
  return joinRun(parts)
}

function joinRun(parts: string[]): string {
  return normalizeWhiteSpace(parts.join(' ')).replace(/ ([,.;:!?)])/g, '$1')
}

function headingLevel(node: AriaNodeJSON): number {
  return Math.min(6, Math.max(1, Math.round(node.level ?? 2)))
}

function attributes(node: AriaNodeJSON, element: Element, field: FieldClass | undefined): ObservationAttributes {
  const attrs: ObservationAttributes = {}
  if (node.checked === true) attrs.checked = true
  if (node.selected) attrs.selected = true
  if (node.disabled) attrs.disabled = true
  if (element.matches(':required') || element.getAttribute('aria-required')?.toLowerCase() === 'true') attrs.required = true
  if (node.expanded) attrs.expanded = true
  else if (element.getAttribute('aria-expanded')?.toLowerCase() === 'false') attrs.collapsed = true
  if (field !== undefined) {
    const value = maskValue(element, field, controlValue(element) ?? node.text ?? '')
    if (value !== undefined) attrs.value = value
    attrs.field = field
  }
  if (element instanceof HTMLSelectElement && element.options.length > 0 && !isSecretClass(field)) attrs.options = element.options.length
  return attrs
}

// A select of a secret class, such as a card expiry, sends no option list: the selected flags would show the choice.
function optionsOf(element: Element, field: FieldClass | undefined): ObservationOption[] {
  if (!(element instanceof HTMLSelectElement) || isSecretClass(field)) return []
  return Array.from(element.options, (option) => ({ text: pageString(option.text, LABEL_UNITS), selected: option.selected })).slice(0, MAX_OPTIONS)
}

function isSecretClass(field: FieldClass | undefined): boolean {
  return field !== undefined && SECRET_FIELD_CLASSES.has(field)
}
