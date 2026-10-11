import { describe, expect, it } from 'vitest'
import { FieldClass, SECRET_FIELD_CLASSES as CONTRACT_SECRET_FIELD_CLASSES, SECRET_MARKER as CONTRACT_SECRET_MARKER } from '../../agent-contracts'
import { SECRET_FIELD_CLASSES, SECRET_MARKER, classifyField, isSecretField, type FieldFacts } from './fields'

function facts(over: Partial<FieldFacts> = {}): FieldFacts {
  return { tag: 'input', type: 'text', autocomplete: '', inputmode: '', maxlength: undefined, name: '', id: '', label: '', placeholder: '', groupSize: 1, ...over }
}

const CASES: ReadonlyArray<readonly [string, Partial<FieldFacts>, FieldClass]> = [
  ['a password type', { type: 'password' }, 'password'],
  ['a one-time-code autocomplete', { autocomplete: 'one-time-code' }, 'otp'],
  ['a row of single-digit boxes', { maxlength: 1, inputmode: 'numeric', groupSize: 6 }, 'otp'],
  ['a UPI PIN label', { label: 'UPI PIN' }, 'upi_pin'],
  ['a PIN code label with 6 digits', { label: 'PIN code', maxlength: 6 }, 'pincode'],
  ['a cc-number autocomplete', { autocomplete: 'cc-number' }, 'card'],
  ['a cc-csc autocomplete', { autocomplete: 'cc-csc' }, 'cvv'],
  ['a search type', { type: 'search' }, 'search'],
  ['a tel autocomplete', { autocomplete: 'tel' }, 'phone'],
  ['a flat and house label', { label: 'Flat, house no.' }, 'address_line1'],
  ['nothing known', {}, 'other'],

  ['a current-password autocomplete', { autocomplete: 'current-password' }, 'password'],
  ['a sectioned cc-exp autocomplete', { autocomplete: 'section-pay billing cc-exp' }, 'card'],
  ['a camelCase card name', { name: 'cardNumber' }, 'card'],
  ['a card name label', { label: 'Name on card' }, 'card'],
  ['a gift card code label', { label: 'Gift card code' }, 'coupon'],
  ['a CVV label', { label: 'CVV' }, 'cvv'],
  ['a security code label', { label: 'Security code' }, 'cvv'],
  ['an OTP label', { label: 'Enter OTP' }, 'otp'],
  ['an OTP name with a digit', { name: 'otp1' }, 'otp'],
  ['a verification code label', { label: 'Verification code' }, 'otp'],
  ['a tel box labelled OTP', { type: 'tel', label: 'Enter OTP' }, 'otp'],
  ['a Hindi OTP label', { label: 'ओटीपी दर्ज करें' }, 'otp'],
  ['an Aadhaar label', { label: 'Aadhaar number' }, 'aadhaar'],
  ['a PAN label', { label: 'PAN card number' }, 'pan'],
  ['a bare PIN with 4 digits', { label: 'PIN', maxlength: 4 }, 'upi_pin'],
  ['a bare PIN with 6 digits', { label: 'PIN', maxlength: 6 }, 'pincode'],
  ['an mpin name', { name: 'mpin' }, 'upi_pin'],
  ['a postal-code autocomplete', { autocomplete: 'postal-code' }, 'pincode'],
  ['a Hindi pin code label', { label: 'पिन कोड' }, 'pincode'],
  ['a search placeholder', { placeholder: 'Search "milk"' }, 'search'],
  ['a q name', { name: 'q' }, 'search'],
  ['a location search label', { label: 'Search delivery location' }, 'search'],
  ['a pincode label that says search', { label: 'Search by pincode' }, 'pincode'],
  ['a mobile label', { label: 'Mobile number' }, 'phone'],
  ['a Hindi mobile label', { label: 'मोबाइल नंबर' }, 'phone'],
  ['a tel type', { type: 'tel' }, 'phone'],
  ['an email type', { type: 'email' }, 'email'],
  ['an email label', { label: 'Email address' }, 'email'],
  ['a coupon label', { label: 'Apply coupon' }, 'coupon'],
  ['a quantity label', { label: 'Qty' }, 'quantity'],
  ['a flat, house and name label', { label: 'Flat / House no / Building name' }, 'address_line1'],
  ['an area label', { label: 'Area, Street, Sector, Village' }, 'address_line2'],
  ['a numbered address line', { name: 'address_line2' }, 'address_line2'],
  ['a bare address label', { label: 'Address' }, 'address_line1'],
  ['a city label', { label: 'City' }, 'city'],
  ['a state select', { tag: 'select', label: 'State' }, 'state'],
  ['a full name label', { label: 'Full name' }, 'name'],
  ['a user name label', { label: 'Username' }, 'other'],
  ['a coupon code label', { label: 'Enter coupon code' }, 'coupon'],
  ['a promo name', { name: 'promoCode' }, 'coupon'],
  ['a card number label', { label: 'Card number' }, 'card'],
  ['a single-digit tel row', { type: 'tel', maxlength: 1, groupSize: 6 }, 'otp'],
  ['a code label alone', { label: 'Code' }, 'otp'],
  ['a code placeholder in a coupon box', { label: 'Have a coupon?', placeholder: 'Code' }, 'coupon'],
  ['a referral code', { label: 'Referral code' }, 'other'],
  ['a card number placeholder', { placeholder: '0000 0000 0000 0000' }, 'card'],
  ['a name that holds adar', { label: 'Radar range' }, 'other'],
  ['delivery instructions', { label: 'Delivery instructions' }, 'other'],
  ['a pincode id', { id: 'delivery-pincode' }, 'pincode'],
  ['a mobile placeholder', { placeholder: 'Enter mobile number' }, 'phone'],
  ['a tel box for the code that was sent', { type: 'tel', label: 'Enter the code sent to your mobile' }, 'otp'],
  ['a code that was received', { label: 'Code received on your phone' }, 'otp'],
  ['a code to verify', { type: 'tel', placeholder: 'Verify code' }, 'otp'],
  ['a Hindi code that was sent', { type: 'tel', label: 'आपके मोबाइल पर भेजा गया कोड' }, 'otp'],
  ['a promo code that was received', { label: 'Promo code received' }, 'coupon'],
  ['a real phone field', { type: 'tel', autocomplete: 'tel', label: 'Mobile number' }, 'phone'],
  ['a phone field that says we send a code', { type: 'tel', label: 'Mobile number', placeholder: 'We will send a code' }, 'phone'],
  ['an e-mail name', { name: 'e-mail' }, 'email'],
  ['a PIN code to verify delivery', { label: 'Enter PIN code to verify delivery', inputmode: 'numeric' }, 'pincode'],
  ['a pincode that a code was sent for', { placeholder: 'Pincode where the code was sent' }, 'pincode'],
  ['a Hindi pin code where the order is sent', { label: 'पिन कोड जहाँ ऑर्डर भेजा जाएगा' }, 'pincode'],
  ['an OTP code label', { label: 'Enter the OTP code' }, 'otp'],
  ['a one time code label', { label: 'One time code' }, 'otp'],
]

describe('classifyField', () => {
  it.each(CASES)('%s', (_label, over, expected) => {
    expect(classifyField(facts(over))).toBe(expected)
  })

  it('returns only contract field classes', () => {
    for (const [, over] of CASES) expect(FieldClass.options).toContain(classifyField(facts(over)))
  })

  it('does not take a lone single-digit box for an OTP', () => {
    expect(classifyField(facts({ maxlength: 1, groupSize: 1 }))).toBe('other')
    expect(classifyField(facts({ maxlength: 1, groupSize: 3 }))).toBe('other')
  })
})

describe('the copies of the contract values', () => {
  it('keeps the secret classes of the contract', () => {
    expect(SECRET_FIELD_CLASSES).toEqual(CONTRACT_SECRET_FIELD_CLASSES)
    for (const field of FieldClass.options) expect(isSecretField(field)).toBe(CONTRACT_SECRET_FIELD_CLASSES.includes(field))
  })

  it('keeps the secret marker of the contract', () => {
    expect(SECRET_MARKER).toBe(CONTRACT_SECRET_MARKER)
  })
})
