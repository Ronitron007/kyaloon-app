import type { FieldClass } from '../../agent-contracts'
import { normalizeWhiteSpace, pageString, TEXT_UNITS } from '../text'
import { CHROMIUM_AUTOFILL_PATTERNS as CHROMIUM } from '../vendor/chromium-autofill/patterns'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { isEditingHost } from '../vendor/playwright/injected/roleUtils'

export type FieldFacts = {
  tag: string
  type: string
  autocomplete: string
  inputmode: string
  maxlength: number | undefined
  name: string
  id: string
  label: string
  placeholder: string
  groupSize: number
}

export type PageField = { element: Element; field: FieldClass }

export const SECRET_MARKER = '{{secret}}'
export const SECRET_FIELD_CLASSES: ReadonlySet<FieldClass> = new Set<FieldClass>(['password', 'otp', 'card', 'cvv', 'upi_pin', 'pan', 'aadhaar'])
export const ADDRESS_LINE_CLASSES: ReadonlySet<FieldClass> = new Set<FieldClass>(['address_line1', 'address_line2'])

type LabelRule = readonly [FieldClass, RegExp[]]

function labelRules(...entries: Array<readonly [FieldClass, readonly string[]]>): LabelRule[] {
  return entries.map(([field, patterns]) => [field, patterns.map((pattern) => new RegExp(pattern, 'i'))])
}

const PHONE_LABELS = [...CHROMIUM.PHONE, 'मोबाईल|फ़?ोन|फ़ोन']
const CODE_WORD = '(?:(?<!(?:country|dial(?:l?ing)?|area|isd|std).?)code|otp|one.?time|कोड|ओटीपी)'
const PHONE_DIGITS = '\\+?\\d(?:[\\s-]?\\d){9,}'
const PHONE_ENTRY = new RegExp(
  `^(?:(?:please\\s+)?(?:enter|type|provide|add|give)\\s+)?(?:your\\s+|the\\s+)?(?:registered\\s+)?(?:mobile|phone|cell|contact|whats.?app)(?:\\s*phone)?\\s*(?:number|no\\b)|^(?:मोबाइल|मोबाईल|फ़?ोन|फ़ोन)\\s*(?:नंबर|नम्बर)`,
  'i',
)
const CODE_AFTER_PHONE = new RegExp(`${CODE_WORD}|verification|\\bpin\\b`, 'i')
const RECEIVE_VERB = /\b(?:sen(?:t|d|ds|ding)|receive[ds]?|get|texted)\b|भेज|प्राप्त/i
const PHONE_LENGTH = 10
const SENT_OR_CONTACT = `(?:\\b(?:sen(?:t|d|ds|ding)|receive[ds]?|texted)\\b|sms|whats.?app|भेज|${PHONE_DIGITS}|${[...PHONE_LABELS, ...CHROMIUM.EMAIL_ADDRESS].join('|')})`
const CARD_EXPIRY = 'expir|\\bexp\\.?\\s?(?:date|month|year|mm|yy)\\b|valid\\s?(?:thru|through|till|until)\\b|\\bmm\\s?/\\s?yy\\b|एक्सपायरी|समाप्ति.?(?:तिथि|माह|महीना|वर्ष|साल)'
const PIN_WORD = '(?:\\bpin\\b|पिन)'
const PLACE_WORD = '(?:deliver\\w*|area|location|डिलीवरी|क्षेत्र)'
// A delivery pincode: "PIN" next to "6 digit" or to a delivery word. A UPI PIN matches the secret rules first, and a
// "PIN" with no such word stays a secret through the code length rule.
const PINCODE_PIN = `(?:6|six|छह)\\s?(?:digit|अंक)\\S*(?:\\s\\S+){0,2}\\s?${PIN_WORD}|${PLACE_WORD}\\W{0,3}${PIN_WORD}|${PIN_WORD}\\W{0,3}(?:of|for|to)?\\W{0,3}${PLACE_WORD}`

const SECRET_LABELS = labelRules(
  ['otp', [`${CODE_WORD}[\\s\\S]*${SENT_OR_CONTACT}|${SENT_OR_CONTACT}[\\s\\S]*${CODE_WORD}`]],
  ['cvv', ['cvv|cvc|\\bcid\\b|card.?(?:verification|security)|security.?code|सीवीवी']],
  ['otp', [...CHROMIUM.ONE_TIME_CODE, 'one.?time.?(?:password|code|pin)|pass.?code|verification.?code|ओटीपी|सत्यापन.?कोड|वन.?टाइम']],
  ['upi_pin', ['upi.?pin|यूपीआई.?पिन']],
  ['pan', ['\\bpan\\b|pan.?(?:card|number|no)\\b|permanent.?account|पैन']],
  ['aadhaar', ['aadh?aa?r|adhaar|आधार']],
  ['card', [...CHROMIUM.CREDIT_CARD_NUMBER, 'कार्ड.?(?:नंबर|संख्या)', CARD_EXPIRY]],
  ['otp', ['verification']],
  ['cvv', CHROMIUM.CREDIT_CARD_VERIFICATION_CODE],
  ['password', ['password|passwd|\\bpwd\\b|पासवर्ड']],
)

const OTHER_LABELS = labelRules(
  ['pincode', [...CHROMIUM.ZIP_CODE, PINCODE_PIN]],
  ['phone', PHONE_LABELS],
  ['email', CHROMIUM.EMAIL_ADDRESS],
  ['address_line2', ['line.?(?:2|two)\\b|address.?2|addr.?2']],
  ['address_line1', [...CHROMIUM.ADDRESS_LINE_1, ...CHROMIUM.IN_STREET_LOCATION, 'पता|मकान|फ्लैट|भवन|गली']],
  ['city', CHROMIUM.CITY],
  ['state', CHROMIUM.STATE],
  ['address_line2', [...CHROMIUM.IN_DEPENDENT_LOCALITY, ...CHROMIUM.LANDMARK, 'क्षेत्र|इलाका|इलाक़ा|इलाक़ा|मोहल्ला|कॉलोनी|सेक्टर|लैंडमार्क']],
  ['name', [...CHROMIUM.FULL_NAME, ...CHROMIUM.FIRST_NAME, ...CHROMIUM.LAST_NAME]],
  ['coupon', [...CHROMIUM.MERCHANT_PROMO_CODE, 'coupon|promo|voucher|कूपन']],
  ['quantity', ['\\bqty\\b|quantity|मात्रा']],
  ['search', [...CHROMIUM.SEARCH_TERM, 'खोज']],
)

const AUTOCOMPLETE = new Map<string, FieldClass>([
  ['one-time-code', 'otp'],
  ['current-password', 'password'],
  ['new-password', 'password'],
  ['cc-number', 'card'],
  ['cc-exp', 'card'],
  ['cc-exp-month', 'card'],
  ['cc-exp-year', 'card'],
  ['cc-csc', 'cvv'],
  ['tel', 'phone'],
  ['tel-national', 'phone'],
  ['tel-local', 'phone'],
  ['email', 'email'],
  ['postal-code', 'pincode'],
  ['street-address', 'address_line1'],
  ['address-line1', 'address_line1'],
  ['address-line2', 'address_line2'],
  ['address-line3', 'address_line2'],
  ['address-level2', 'city'],
  ['address-level1', 'state'],
  ['name', 'name'],
  ['given-name', 'name'],
  ['family-name', 'name'],
  ['cc-name', 'name'],
])

const INPUT_TYPES = new Map<string, FieldClass>([
  ['password', 'password'],
  ['search', 'search'],
  ['email', 'email'],
])

const NOT_TEXT_INPUTS = new Set(['hidden', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'range', 'color'])
const NUMERIC_INPUT_MODES = new Set(['numeric', 'tel', 'decimal'])
const NUMERIC_TYPES = new Set(['tel', 'number'])
const CODE_BOXES = 4
const CODE_BOX_LEVELS = 3
const CODE_LENGTHS = { min: 4, max: 8 }

export function classifyField(facts: FieldFacts): FieldClass {
  const texts = [facts.label, facts.placeholder, facts.name, facts.id].filter((text) => text !== '')
  return (
    byAutocomplete(facts.autocomplete) ??
    byLabel([facts.placeholder, facts.name].filter((text) => text !== ''), SECRET_LABELS) ??
    (isPhoneEntry(facts) ? 'phone' : undefined) ??
    byLabel(texts, SECRET_LABELS) ??
    (facts.maxlength === 1 && facts.groupSize >= CODE_BOXES ? 'otp' : undefined) ??
    INPUT_TYPES.get(facts.type) ??
    byLabel(texts, OTHER_LABELS) ??
    (isCodeLength(facts) ? 'otp' : undefined) ??
    (facts.type === 'tel' ? 'phone' : undefined) ??
    'other'
  )
}

function fieldFactsOf(element: Element): FieldFacts {
  const maxLength = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element.maxLength : -1
  return {
    tag: element.localName,
    type: element instanceof HTMLInputElement ? element.type : '',
    autocomplete: element.getAttribute('autocomplete') ?? '',
    inputmode: element.getAttribute('inputmode') ?? '',
    maxlength: maxLength > 0 ? maxLength : undefined,
    name: element.getAttribute('name') ?? '',
    id: element.id,
    label: labelOf(element),
    placeholder: element.getAttribute('placeholder') ?? '',
    groupSize: maxLength === 1 ? codeBoxGroupSize(element) : 1,
  }
}

export function fieldClassOf(element: Element): FieldClass {
  return classifyField(fieldFactsOf(element))
}

export function isSecretField(element: Element): boolean {
  return isPasswordInput(element) || SECRET_FIELD_CLASSES.has(fieldClassOf(element))
}

export function maskValue(element: Element, field: FieldClass, raw: string): string | undefined {
  if (field === 'password' || isPasswordInput(element)) return undefined
  if (SECRET_FIELD_CLASSES.has(field)) return raw === '' || isPlaceholderChoice(element) ? '' : SECRET_MARKER
  return pageString(raw, TEXT_UNITS)
}

// A select shows a placeholder option, such as "Month", until a choice is made: an option with an empty value, or a disabled one.
function isPlaceholderChoice(element: Element): boolean {
  return element instanceof HTMLSelectElement && !Array.from(element.selectedOptions).some((option) => option.value !== '' && !option.disabled)
}

export function pageFields(): PageField[] {
  return Array.from(document.querySelectorAll('input, textarea, select'))
    .filter((element) => !(element instanceof HTMLInputElement && NOT_TEXT_INPUTS.has(element.type)) && isElementVisible(element))
    .map((element) => ({ element, field: fieldClassOf(element) }))
}

function byAutocomplete(autocomplete: string): FieldClass | undefined {
  const tokens = autocomplete.toLowerCase().split(/\s+/)
  return tokens.map((token) => AUTOCOMPLETE.get(token)).findLast((field) => field !== undefined)
}

function byLabel(texts: string[], rules: LabelRule[]): FieldClass | undefined {
  return rules.find(([, patterns]) => patterns.some((pattern) => texts.some((text) => pattern.test(text))))?.[0]
}

function isPhoneEntry({ type, maxlength, label, placeholder }: FieldFacts): boolean {
  if (type === 'password' || (maxlength !== undefined && maxlength < PHONE_LENGTH)) return false
  const text = label || placeholder
  const entry = PHONE_ENTRY.exec(text)
  if (entry === null) return false
  const rest = text.slice(entry[0].length)
  const code = CODE_AFTER_PHONE.exec(rest)
  return code === null || RECEIVE_VERB.test(rest.slice(0, code.index))
}

function isCodeLength({ inputmode, type, maxlength }: FieldFacts): boolean {
  const numeric = NUMERIC_INPUT_MODES.has(inputmode.toLowerCase()) || NUMERIC_TYPES.has(type)
  return numeric && maxlength !== undefined && maxlength >= CODE_LENGTHS.min && maxlength <= CODE_LENGTHS.max
}

function isPasswordInput(element: Element): boolean {
  return element instanceof HTMLInputElement && element.type === 'password'
}

// An element whose content is a value: an input, a text area, a select, or an editing host (an element with its own
// contenteditable attribute). The text walker never reads it, and a name never takes its text.
export function isField(element: Element): boolean {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement || isEditingHost(element)
}

export function controlValue(element: Element): string | undefined {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value
  if (element instanceof HTMLSelectElement) return element.selectedOptions[0]?.text ?? ''
  if (element instanceof HTMLElement && isEditingHost(element)) return element.innerText
  return undefined
}

function labelOf(element: Element): string {
  const labelledBy = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter((id) => id !== '')
  const labels = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement ? Array.from(element.labels ?? []) : []
  const parts = [
    ...labelledBy.map((id) => element.ownerDocument.getElementById(id)?.textContent ?? ''),
    element.getAttribute('aria-label') ?? '',
    ...labels.map((label) => label.textContent ?? ''),
    element.getAttribute('title') ?? '',
  ]
  return normalizeWhiteSpace(parts.join(' '))
}

function codeBoxGroupSize(element: Element): number {
  let scope = element.parentElement
  for (let level = 0; scope !== null && level < CODE_BOX_LEVELS; level += 1, scope = scope.parentElement) {
    const boxes = Array.from(scope.querySelectorAll('input')).filter((input) => input.maxLength === 1).length
    if (boxes > 1) return boxes
  }
  return 1
}
