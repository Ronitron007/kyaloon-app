import { describe, expect, it } from 'vitest'
import { SECRET_FIELD_CLASSES as CONTRACT_SECRET_FIELD_CLASSES, SECRET_MARKER as CONTRACT_SECRET_MARKER, type FieldClass } from '../../agent-contracts'
import { classifyField, SECRET_FIELD_CLASSES, SECRET_MARKER, type FieldFacts } from './fields'

const NO_FACTS: FieldFacts = { tag: 'input', type: 'text', autocomplete: '', inputmode: '', maxlength: undefined, name: '', id: '', label: '', placeholder: '', groupSize: 1 }

describe('the runtime copies of the contract secret constants', () => {
  it('SECRET_MARKER equals the contract marker', () => {
    expect(SECRET_MARKER).toBe(CONTRACT_SECRET_MARKER)
  })

  it('SECRET_FIELD_CLASSES holds the contract secret classes', () => {
    expect([...SECRET_FIELD_CLASSES]).toEqual([...CONTRACT_SECRET_FIELD_CLASSES])
  })
})

describe('classifyField', () => {
  it.each<[string, FieldClass, Partial<FieldFacts>]>([
    ['type password', 'password', { type: 'password' }],
    ['autocomplete one-time-code', 'otp', { autocomplete: 'one-time-code' }],
    ['six numeric boxes of one character', 'otp', { maxlength: 1, inputmode: 'numeric', groupSize: 6 }],
    ['the label UPI PIN', 'upi_pin', { label: 'UPI PIN' }],
    ['the label PIN code with maxlength 6', 'pincode', { label: 'PIN code', maxlength: 6 }],
    ['autocomplete cc-number', 'card', { autocomplete: 'cc-number' }],
    ['autocomplete cc-csc', 'cvv', { autocomplete: 'cc-csc' }],
    ['type search', 'search', { type: 'search' }],
    ['autocomplete tel', 'phone', { autocomplete: 'tel' }],
    ['the label Flat, house no.', 'address_line1', { label: 'Flat, house no.' }],
    ['no known fact', 'other', {}],
  ])('%s gives %s', (_name, field, facts) => {
    expect(classifyField({ ...NO_FACTS, ...facts })).toBe(field)
  })

  it.each<[string, FieldClass, Partial<FieldFacts>]>([
    ['ओटीपी दर्ज करें', 'otp', { label: 'ओटीपी दर्ज करें' }],
    ['कार्ड नंबर', 'card', { label: 'कार्ड नंबर' }],
    ['सीवीवी', 'cvv', { placeholder: 'सीवीवी' }],
    ['यूपीआई पिन', 'upi_pin', { label: 'यूपीआई पिन' }],
    ['मोबाइल नंबर', 'phone', { label: 'मोबाइल नंबर' }],
    ['फ़ोन नंबर with the nukta as one code point', 'phone', { label: 'फ़ोन नंबर' }],
    ['फ़ोन नंबर with the nukta as a mark', 'phone', { label: 'फ़ोन नंबर' }],
    ['पिन कोड', 'pincode', { label: 'पिन कोड' }],
    ['मकान नंबर', 'address_line1', { label: 'मकान नंबर' }],
    ['क्षेत्र / इलाका', 'address_line2', { placeholder: 'क्षेत्र / इलाका' }],
  ])('the Hindi label %s gives %s', (_name, field, facts) => {
    expect(classifyField({ ...NO_FACTS, ...facts })).toBe(field)
  })

  it.each<[string, FieldClass, Partial<FieldFacts>]>([
    ['a password-type field with the placeholder CVV', 'cvv', { type: 'password', placeholder: 'CVV' }],
    ['a text field with the label Password, after a show-password toggle', 'password', { label: 'Password' }],
    ['the name verificationCode', 'otp', { name: 'verificationCode' }],
    ['four one-character tel boxes', 'otp', { type: 'tel', maxlength: 1, groupSize: 4 }],
    ['a numeric field of 6 characters with no label', 'otp', { inputmode: 'numeric', maxlength: 6 }],
    ['a numeric field of 6 characters with the label PIN code', 'pincode', { inputmode: 'numeric', maxlength: 6, label: 'PIN code' }],
    ['a tel field of 10 characters with no label', 'phone', { type: 'tel', inputmode: 'numeric', maxlength: 10 }],
    ['a tel field with no label', 'phone', { type: 'tel' }],
    ['the label UPI ID', 'other', { label: 'UPI ID' }],
    ['the label PAN card number', 'pan', { label: 'PAN card number' }],
    ['the label Aadhaar number', 'aadhaar', { label: 'Aadhaar number' }],
    ['the label Address line 2', 'address_line2', { label: 'Address line 2' }],
    ['a sectioned autocomplete shipping address-line1', 'address_line1', { autocomplete: 'section-home shipping address-line1' }],
    ['the label Receiver’s name', 'name', { label: 'Receiver’s name' }],
    ['the label Coupon code', 'coupon', { label: 'Coupon code' }],
    ['a number field with the label Quantity', 'quantity', { type: 'number', label: 'Quantity' }],
  ])('%s gives %s', (_name, field, facts) => {
    expect(classifyField({ ...NO_FACTS, ...facts })).toBe(field)
  })
})
