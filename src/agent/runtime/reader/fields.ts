/*!
 * The label patterns below are a subset of the Chromium autofill patterns, in English with Hindi additions:
 * components/autofill/core/browser/form_parsing/resources/legacy_regex_patterns.json,
 * chromium/src commit 4afca57b57f531a92ffc15af0ffb5cf0038fb273.
 *
 * Copyright 2015 The Chromium Authors
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are
 * met:
 *
 *    * Redistributions of source code must retain the above copyright
 * notice, this list of conditions and the following disclaimer.
 *    * Redistributions in binary form must reproduce the above
 * copyright notice, this list of conditions and the following disclaimer
 * in the documentation and/or other materials provided with the
 * distribution.
 *    * Neither the name of Google LLC nor the names of its
 * contributors may be used to endorse or promote products derived from
 * this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
 * "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
 * LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
 * A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
 * OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
 * SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
 * LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
 * DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
 * THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
import type { FieldClass } from '../../agent-contracts'
import { pageString, TEXT_UNITS } from '../text'
import { getElementAccessibleNameText } from '../vendor/playwright/injected/roleUtils'
import { isPresent, type Viewport } from './layout'

// The runtime bundle must not import zod, so it cannot import these two values from the contract.
// fields.test.ts compares both copies with the contract exports.
export const SECRET_MARKER = '{{secret}}'
export const SECRET_FIELD_CLASSES: readonly FieldClass[] = ['password', 'otp', 'card', 'cvv', 'upi_pin', 'pan', 'aadhaar']

export function isSecretField(field: FieldClass): boolean {
  return SECRET_FIELD_CLASSES.includes(field)
}

export interface FieldFacts {
  tag: string
  type: string
  autocomplete: string
  inputmode: string
  maxlength: number | undefined
  name: string
  id: string
  label: string
  placeholder: string
  /** The count of single-character boxes in the row that holds this field. 1 when the field is not in a row. */
  groupSize: number
}

const MIN_OTP_ROW = 4
const PIN_CODE_LENGTH = 6
const MAX_HINT_UNITS = 200
const MAX_ROW_LEVELS = 4

// Chromium gave the base of the card, CVV, one-time code, zip, phone, email, promo code, search, address, city, state
// and name patterns. The UPI PIN, Aadhaar, PAN, quantity, landmark and Hindi parts are Kyaloon additions.
const UPI_PIN = /\bupi\b.{0,24}\bpin\b|\bpin\b.{0,24}\bupi\b|\bm ?pin\b|\b(?:atm|debit|transaction|txn|secret|secure|security|login|card) pin\b|यूपीआई/
const CVV = /\bcv[vcnd] ?2?\b|\bcsc\b|\bccv\b|\bcid\b|\bsecurity (?:code|value|number)\b|\bcard (?:code|identification|verification)\b|\bverification value\b/
const OTP = /\botp\b|\bone time\b|\bverification code\b|\bverify code\b|\b2fa\b|\bsix digit\b|\b(?:\d+|four|six) digit (?:code|otp|pin)\b|\bsms code\b|\bauth(?:entication)? code\b|ओटीपी|वन टाइम|सत्यापन/
const ONLY_CODE = new Set(['code', 'enter code', 'enter the code', 'otp code'])
const OTHER_CODE = /coupon|promo|voucher|giftcard|referral|\brefer\b|invite|offer/
// A code that was sent, received or must be verified. Each part of the hints is tested alone. The OTP rule above
// already catches the OTP and one-time words, so this rule does not repeat them.
const CODE_SENT = /\bcode\b.{0,40}\b(?:sent|received|verify|verification)\b|\b(?:sent|received|verify|verification)\b.{0,40}\bcode\b|कोड.{0,40}(?:भेजा|प्राप्त|सत्यापन)|(?:भेजा|प्राप्त|सत्यापन).{0,40}कोड/
// A delivery PIN code is not a code that was sent: "Enter PIN code to verify delivery" stays a pincode (ruling PB-22).
const PIN_CODE_WORDS = /\bpin ?code\b|पिन ?कोड/
const AADHAAR = /\baa?dh?aa?r|uidai|आधार/
const PAN = /\bpan\b|permanent account|पैन/
const CARD = /\bcard|\bcc\b|\bccn\b|\bacct\b|\bdebit\b|\bcredit\b|\bexpir|\bexp date\b|\bvalid (?:thru|through|till|until)\b|\bmm yy|\b(?:0000|1234|xxxx) (?:0000|1234|xxxx) (?:0000|1234|xxxx) (?:0000|1234|xxxx)\b|कार्ड/
const PASSWORD = /password|passwd|\bpwd\b|\bpasscode\b|पासवर्ड/

const PIN_CODE = /\bzip\b|\bpostal\b|\bpost ?code\b|\bpcode\b|\bpin ?code\b|पिन ?कोड/
const BARE_PIN = /\bpin\b/
const SEARCH = /\bsearch|\bquery\b|\bqry\b|खोज|सर्च/
const PHONE = /phone|mobile|contact number|\btel\b|whatsapp|\bcell\b|मोबाइल|फोन|फ़ोन/
const EMAIL = /\be ?mail|ईमेल/
const COUPON = /coupon|promo|voucher|giftcard|discount code|offer code|कूपन/
const QUANTITY = /\bqty\b|\bquantity\b|\bqnty\b|मात्रा/
const ADDRESS_LINE2_NUMBERED = /address ?line ?(?:2|two)|address 2|addr ?2/
const ADDRESS_LINE1 = /\bflat\b|\bhouse\b|\bbuilding\b|\bapartment\b|\bapt\b|\bplot\b|\bfloor\b|\btower\b|\bsociety\b|address ?line ?(?:1|one)|address 1|addr ?1|street address|मकान|फ्लैट/
const ADDRESS_LINE2 = /\bareas?\b|\bstreet\b|\bsector\b|\bvillage\b|\blandmark\b|\blocality\b|\bcolony\b|\broad\b|\bsuite\b|\bneighbou?rhood\b|लैंडमार्क|इलाका|क्षेत्र/
const ADDRESS = /\baddress\b|पता/
const CITY = /\bcity\b|\btown\b|\bsuburb\b|\bdistrict\b|शहर|गाँव|गांव|जिला/
const STATE = /\bstate\b|\bprovince\b|\bregion\b|राज्य/
const NOT_A_PERSON_NAME = /user ?name|nick ?name|company|business|organi[sz]ation/
const PERSON_NAME = /\bname\b|\bfname\b|\blname\b|surname|receiver|recipient|नाम/

// Only the autocomplete tokens that name a class. Other tokens (section, shipping, home, work) give nothing.
const PLAIN_TOKENS: ReadonlyMap<string, FieldClass> = new Map([
  ['tel', 'phone'],
  ['tel-national', 'phone'],
  ['tel-local', 'phone'],
  ['tel-area-code', 'phone'],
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
  ['additional-name', 'name'],
  ['family-name', 'name'],
])

function hint(raw: string): string {
  return raw
    .slice(0, MAX_HINT_UNITS)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])([0-9])/g, '$1 $2')
    .replace(/([0-9])([A-Za-z])/g, '$1 $2')
    .replace(/[_\-./\\[\]()*:,;]+/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function secretToken(tokens: readonly string[]): FieldClass | undefined {
  for (const token of tokens) {
    if (token === 'one-time-code') return 'otp'
    if (token === 'cc-csc') return 'cvv'
    if (token.startsWith('cc-')) return 'card'
    if (token === 'current-password' || token === 'new-password') return 'password'
  }
  return undefined
}

function plainToken(tokens: readonly string[]): FieldClass | undefined {
  for (const token of tokens) {
    const field = PLAIN_TOKENS.get(token)
    if (field !== undefined) return field
  }
  return undefined
}

function secretByText(text: string, parts: readonly string[]): FieldClass | undefined {
  if (UPI_PIN.test(text)) return 'upi_pin'
  if (CVV.test(text)) return 'cvv'
  if (OTP.test(text)) return 'otp'
  const codeSent = !PIN_CODE_WORDS.test(text)
  if (!OTHER_CODE.test(text) && parts.some((part) => ONLY_CODE.has(part) || (codeSent && CODE_SENT.test(part)))) return 'otp'
  if (AADHAAR.test(text)) return 'aadhaar'
  if (PAN.test(text)) return 'pan'
  if (CARD.test(text)) return 'card'
  if (PASSWORD.test(text)) return 'password'
  return undefined
}

function addressByText(text: string): FieldClass | undefined {
  if (ADDRESS_LINE2_NUMBERED.test(text)) return 'address_line2'
  if (ADDRESS_LINE1.test(text)) return 'address_line1'
  if (ADDRESS_LINE2.test(text)) return 'address_line2'
  if (ADDRESS.test(text)) return 'address_line1'
  return undefined
}

function plainByText(text: string, facts: FieldFacts): FieldClass | undefined {
  if (PIN_CODE.test(text)) return 'pincode'
  if (BARE_PIN.test(text)) return facts.maxlength === PIN_CODE_LENGTH ? 'pincode' : 'upi_pin'
  if (SEARCH.test(text) || facts.name.toLowerCase() === 'q') return 'search'
  if (PHONE.test(text)) return 'phone'
  if (EMAIL.test(text)) return 'email'
  if (COUPON.test(text)) return 'coupon'
  if (QUANTITY.test(text)) return 'quantity'
  const address = addressByText(text)
  if (address !== undefined) return address
  if (CITY.test(text)) return 'city'
  if (STATE.test(text)) return 'state'
  if (NOT_A_PERSON_NAME.test(text)) return 'other'
  if (PERSON_NAME.test(text)) return 'name'
  return undefined
}

/**
 * The class of a field. The first rule that matches wins, and every secret rule comes before any other rule,
 * so a doubt gives a secret class and a masked value.
 */
export function classifyField(facts: FieldFacts): FieldClass {
  if (facts.type === 'password') return 'password'
  const tokens = facts.autocomplete.toLowerCase().split(/\s+/)
  const byToken = secretToken(tokens)
  if (byToken !== undefined) return byToken
  const parts = [facts.name, facts.id, facts.label, facts.placeholder].map(hint)
  const text = parts.join(' | ').replace(/\bgift ?cards?\b/g, 'giftcard')
  const secret = secretByText(text, parts)
  if (secret !== undefined) return secret
  if (facts.maxlength === 1 && facts.groupSize >= MIN_OTP_ROW) return 'otp'
  const plain = plainToken(tokens)
  if (plain !== undefined) return plain
  if (facts.type === 'search' || facts.inputmode.toLowerCase() === 'search') return 'search'
  const byText = plainByText(text, facts)
  if (byText !== undefined) return byText
  if (facts.type === 'tel') return 'phone'
  if (facts.type === 'email') return 'email'
  return 'other'
}

function groupSizeOf(element: Element): number {
  let level: Element | null = element.parentElement
  for (let depth = 0; depth < MAX_ROW_LEVELS && level !== null && level !== element.ownerDocument.body; depth += 1) {
    const boxes = level.querySelectorAll('input[maxlength="1"]').length
    if (boxes > 1) return boxes
    level = level.parentElement
  }
  return 1
}

function inputType(element: Element): string {
  if (element.getAttribute('role') === 'searchbox') return 'search'
  return element instanceof HTMLInputElement ? element.type.toLowerCase() : ''
}

export function readFieldFacts(element: Element, label: string): FieldFacts {
  const typed = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
  const maxlength = typed && element.maxLength >= 0 ? element.maxLength : undefined
  return {
    tag: element.localName,
    type: inputType(element),
    autocomplete: element.getAttribute('autocomplete') ?? '',
    inputmode: element.getAttribute('inputmode') ?? '',
    maxlength,
    name: element.getAttribute('name') ?? '',
    id: element.getAttribute('id') ?? '',
    label,
    placeholder: element.getAttribute('placeholder') ?? '',
    groupSize: maxlength === 1 ? groupSizeOf(element) : 1,
  }
}

function matches(element: Element, selector: string): boolean {
  try {
    return element.matches(selector)
  } catch {
    return false
  }
}

// WebKit knows both names. Each one goes alone, because one unknown name makes a whole selector list fail.
function isAutofilled(element: Element): boolean {
  return matches(element, ':-webkit-autofill') || matches(element, ':autofill')
}

// A select of a secret class (a card expiry month or year) shows the marker when an option other than the empty
// placeholder is chosen. A select of another class has no value: its options show the choice.
function secretSelectValue(select: HTMLSelectElement, field: FieldClass): string | undefined {
  if (!isSecretField(field) || field === 'password') return undefined
  return Array.from(select.selectedOptions).some((option) => option.value !== '' && !option.disabled) ? SECRET_MARKER : ''
}

/**
 * The value of a field as the reply shows it. A secret field gives the marker when it holds anything or when the
 * browser filled it, and nothing for a password. The value is read live, so a value that a script or the browser
 * set is masked as well. A select of a secret class gives the marker, or nothing when no option is chosen. Any other field that is not an input or a text area gives no value.
 */
export function fieldValue(element: Element, field: FieldClass): string | undefined {
  if (element instanceof HTMLSelectElement) return secretSelectValue(element, field)
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return undefined
  if (!isSecretField(field)) return pageString(element.value, TEXT_UNITS)
  if (field === 'password') return undefined
  return element.value !== '' || isAutofilled(element) ? SECRET_MARKER : ''
}

/** The class of one field element, with its accessible name as the label. */
export function fieldClassOf(element: Element): FieldClass {
  return classifyField(readFieldFacts(element, getElementAccessibleNameText(element, false)))
}

export interface FieldAttributes {
  field: FieldClass
  value?: string
}

export function readFieldAttributes(element: Element, label: string): FieldAttributes {
  const field = classifyField(readFieldFacts(element, label))
  const value = fieldValue(element, field)
  return value === undefined ? { field } : { field, value }
}

const NO_TEXT_TYPES: ReadonlySet<string> = new Set(['hidden', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'range', 'color'])

export interface PageField {
  element: Element
  field: FieldClass
}

/** The text fields and selects that are present on the page, with their classes. */
export function readPageFields(body: Element, viewport: Viewport): PageField[] {
  const fields: PageField[] = []
  for (const element of body.querySelectorAll('input, textarea, select')) {
    if (element instanceof HTMLInputElement && NO_TEXT_TYPES.has(element.type)) continue
    if (!isPresent(element, body, viewport)) continue
    fields.push({ element, field: fieldClassOf(element) })
  }
  return fields
}
