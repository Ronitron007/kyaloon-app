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
    ['autocomplete cc-exp', 'card', { autocomplete: 'cc-exp' }],
    ['autocomplete cc-exp-month', 'card', { autocomplete: 'cc-exp-month' }],
    ['autocomplete cc-exp-year', 'card', { autocomplete: 'cc-exp-year' }],
    ['the label Expiry', 'card', { label: 'Expiry' }],
    ['the label Expiry date', 'card', { label: 'Expiry date' }],
    ['the label Exp. date', 'card', { label: 'Exp. date' }],
    ['the label Valid thru', 'card', { label: 'Valid thru' }],
    ['the placeholder MM/YY', 'card', { placeholder: 'MM/YY' }],
    ['the placeholder MM / YY', 'card', { placeholder: 'MM / YY' }],
    ['the Hindi label एक्सपायरी', 'card', { label: 'एक्सपायरी' }],
    ['the Hindi label समाप्ति तिथि', 'card', { label: 'समाप्ति तिथि' }],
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

  it.each<[string, FieldClass, Partial<FieldFacts>]>([
    ['a numeric field of 6 characters with the label Enter the 6 digit code sent to your phone', 'otp', { label: 'Enter the 6 digit code sent to your phone', inputmode: 'numeric', maxlength: 6 }],
    ['the label Enter the 6 digit code sent to your phone', 'otp', { label: 'Enter the 6 digit code sent to your phone' }],
    ['the label Code sent to your mobile number', 'otp', { label: 'Code sent to your mobile number' }],
    ['the label Enter the code we sent to 98765 43210', 'otp', { label: 'Enter the code we sent to 98765 43210' }],
    ['the label Enter the code for +91 98765 43210', 'otp', { label: 'Enter the code for +91 98765 43210' }],
    ['the label Enter the code for 9876543210', 'otp', { label: 'Enter the code for 9876543210' }],
    ['the label मोबाइल पर भेजा गया कोड', 'otp', { label: 'मोबाइल पर भेजा गया कोड' }],
    ['a numeric field of 6 characters with the label Verification', 'otp', { label: 'Verification', inputmode: 'numeric', maxlength: 6 }],
    ['the label Verification', 'otp', { label: 'Verification' }],
    ['the label Card verification code', 'cvv', { label: 'Card verification code' }],
    ['the label Enter the code sent to your email', 'otp', { label: 'Enter the code sent to your email' }],
    ['the label Enter the passcode you received', 'otp', { label: 'Enter the passcode you received' }],
    ['the label Enter the code shown on your phone', 'otp', { label: 'Enter the code shown on your phone' }],
    ['the label Enter the code from the SMS', 'otp', { label: 'Enter the code from the SMS' }],
    ['the label Enter the security code sent to your phone', 'otp', { label: 'Enter the security code sent to your phone' }],
    ['the label One Time Passcode', 'otp', { label: 'One Time Passcode' }],
    ['the label Enter the code we texted you', 'otp', { label: 'Enter the code we texted you' }],
    ['the label WhatsApp code', 'otp', { label: 'WhatsApp code' }],
    ['the name smsCode', 'otp', { name: 'smsCode' }],
    ['the label Mobile number verification code', 'otp', { label: 'Mobile number verification code' }],
    ['a tel field of 6 characters with the label Mobile number, then the OTP that we send', 'otp', { type: 'tel', maxlength: 6, label: 'Mobile number, then the OTP that we send' }],
    ['the label CVV verification', 'cvv', { label: 'CVV verification' }],
    ['the label Card security', 'cvv', { label: 'Card security' }],
  ])('a sent code or card context: %s gives %s', (_name, field, facts) => {
    expect(classifyField({ ...NO_FACTS, ...facts })).toBe(field)
  })

  it.each<[string, FieldClass, Partial<FieldFacts>]>([
    ['the label Verification code', 'otp', { label: 'Verification code' }],
    ['the label Enter verification code', 'otp', { label: 'Enter verification code' }],
    ['the label Enter OTP', 'otp', { label: 'Enter OTP' }],
    ['a numeric field of 6 characters with the label OTP', 'otp', { label: 'OTP', inputmode: 'numeric', maxlength: 6 }],
    ['the label सत्यापन कोड', 'otp', { label: 'सत्यापन कोड' }],
    ['the label Enter OTP sent to +91 98765 43210', 'otp', { label: 'Enter OTP sent to +91 98765 43210' }],
    ['the label One-time password', 'otp', { label: 'One-time password' }],
    ['the placeholder Enter 4 digit OTP sent to your phone', 'otp', { placeholder: 'Enter 4 digit OTP sent to your phone' }],
    ['the name otp', 'otp', { name: 'otp' }],
    ['the label CVV', 'cvv', { label: 'CVV' }],
    ['the label CVV/CVC', 'cvv', { label: 'CVV/CVC' }],
    ['the label Card verification value', 'cvv', { label: 'Card verification value' }],
    ['the label Security code', 'cvv', { label: 'Security code' }],
    ['the label Mobile number', 'phone', { label: 'Mobile number' }],
    ['a numeric field of 10 characters with the label Enter mobile number', 'phone', { label: 'Enter mobile number', inputmode: 'numeric', maxlength: 10 }],
    ['the label Search for products', 'search', { label: 'Search for products' }],
    ['the label Apply coupon', 'coupon', { label: 'Apply coupon' }],
    ['the label Flat / House no.', 'address_line1', { label: 'Flat / House no.' }],
    ['a field of 6 characters with the label Pincode', 'pincode', { label: 'Pincode', maxlength: 6 }],
    ['the label Mobile number with country code', 'phone', { label: 'Mobile number with country code' }],
    ['the label Mobile number with country code, for example +91 98765 43210', 'phone', { label: 'Mobile number with country code, for example +91 98765 43210' }],
    ['the label Pincode, for example 560034', 'pincode', { label: 'Pincode, for example 560034' }],
    ['the name phoneCountryCode', 'phone', { name: 'phoneCountryCode' }],
    ['the label Enter your mobile number to get a code', 'phone', { label: 'Enter your mobile number to get a code' }],
    ['a tel field with the label Mobile number We will send an OTP to this number', 'phone', { type: 'tel', label: 'Mobile number We will send an OTP to this number' }],
    ['a tel field with the label Enter mobile number to receive OTP', 'phone', { type: 'tel', label: 'Enter mobile number to receive OTP' }],
  ])('a login or checkout label that keeps its class: %s gives %s', (_name, field, facts) => {
    expect(classifyField({ ...NO_FACTS, ...facts })).toBe(field)
  })

  it.each<[string, FieldClass, Partial<FieldFacts>]>([
    ['a tel field with the label Mobile number verification and the placeholder Enter OTP', 'otp', { type: 'tel', inputmode: 'numeric', label: 'Mobile number verification', placeholder: 'Enter OTP' }],
    ['a tel field with the label Mobile number verification Enter the code sent to 98765 43210', 'otp', { type: 'tel', label: 'Mobile number verification Enter the code sent to 98765 43210' }],
    ['the label Phone number confirmation code', 'otp', { label: 'Phone number confirmation code' }],
    ['the label Mobile number security code', 'otp', { label: 'Mobile number security code' }],
    ['the label Mobile number - Enter OTP', 'otp', { label: 'Mobile number - Enter OTP' }],
    ['the label Mobile number (OTP)', 'otp', { label: 'Mobile number (OTP)' }],
    ['the label Mobile number: enter the code we sent you', 'otp', { label: 'Mobile number: enter the code we sent you' }],
    ['the label मोबाइल नंबर ओटीपी', 'otp', { label: 'मोबाइल नंबर ओटीपी' }],
    ['a numeric tel field with the label Mobile number and the name otp', 'otp', { type: 'tel', inputmode: 'numeric', label: 'Mobile number', name: 'otp' }],
  ])('a code word after the phone words makes a one-time code: %s gives %s', (_name, field, facts) => {
    expect(classifyField({ ...NO_FACTS, ...facts })).toBe(field)
  })

  it.each<[string, FieldClass, Partial<FieldFacts>]>([
    ['a numeric box of 6 characters with the label Deliver to and the placeholder 6 digit PIN', 'pincode', { label: 'Deliver to', placeholder: '6 digit PIN', inputmode: 'numeric', maxlength: 6 }],
    ['the label Delivery PIN', 'pincode', { label: 'Delivery PIN', inputmode: 'numeric', maxlength: 6 }],
    ['the placeholder Area PIN', 'pincode', { placeholder: 'Area PIN' }],
    ['the label PIN for delivery', 'pincode', { label: 'PIN for delivery' }],
    ['the Hindi label डिलीवरी पिन', 'pincode', { label: 'डिलीवरी पिन', inputmode: 'numeric', maxlength: 6 }],
    ['the Hindi placeholder 6 अंकों का पिन', 'pincode', { placeholder: '6 अंकों का पिन', inputmode: 'numeric', maxlength: 6 }],
    ['a numeric box of 6 characters with the label Enter UPI PIN', 'upi_pin', { label: 'Enter UPI PIN', inputmode: 'numeric', maxlength: 6 }],
    ['a numeric box of 6 characters with the label PIN and no other word', 'otp', { label: 'PIN', inputmode: 'numeric', maxlength: 6 }],
    ['a six-box code row with no words', 'otp', { maxlength: 1, inputmode: 'numeric', groupSize: 6 }],
    ['a numeric box of 6 characters with no words', 'otp', { inputmode: 'numeric', maxlength: 6 }],
  ])('a pincode word wins over the code length: %s gives %s', (_name, field, facts) => {
    expect(classifyField({ ...NO_FACTS, ...facts })).toBe(field)
  })
})
