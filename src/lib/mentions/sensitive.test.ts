import { luhn, verhoeff } from 'cdigit'
import { describe, expect, it } from 'vitest'
import { findSensitive, sensitiveAlert } from './sensitive'

const AADHAAR = verhoeff.generate('23456789012')
const CARD = '4111111111111111'

describe('findSensitive', () => {
  it('flags a Luhn card with spaces or hyphens', () => {
    expect(luhn.validate(CARD)).toBe(true)
    expect(findSensitive(`pay ${CARD}`)).toEqual(['card'])
    expect(findSensitive('pay 4111 1111 1111 1111')).toEqual(['card'])
    expect(findSensitive('pay 4111-1111-1111-1111')).toEqual(['card'])
    expect(findSensitive('pay 4111111111111112')).toEqual([])
    expect(findSensitive('4111 1111 1111 1111 12/27 123')).toEqual(['card'])
    expect(findSensitive('Card: 4111 1111 1111 1111 12 27')).toEqual(['card'])
    expect(findSensitive('qty 2 4111 1111 1111 1111')).toEqual(['card'])
    expect(findSensitive('4000 0000 0005 0007')).toEqual(['card'])
  })

  it('flags a Verhoeff Aadhaar as 12 digits or 4-4-4 groups', () => {
    const grouped = `${AADHAAR.slice(0, 4)} ${AADHAAR.slice(4, 8)} ${AADHAAR.slice(8)}`
    const dashed = grouped.replaceAll(' ', '-')
    expect(findSensitive(`id ${AADHAAR}`)).toEqual(['aadhaar'])
    expect(findSensitive(`id ${grouped}`)).toEqual(['aadhaar'])
    expect(findSensitive(`id ${dashed}`)).toEqual(['aadhaar'])
    expect(findSensitive(`id ${AADHAAR}9`)).toEqual([])
    expect(findSensitive(`id ${verhoeff.generate('12345678901')}`)).toEqual([])
    expect(findSensitive(`Aadhaar ${grouped} 9876543210`)).toContain('aadhaar')
  })

  it('flags a PAN and ignores a word whose fourth letter is not in the set', () => {
    expect(findSensitive('pan ABCPE1234F')).toEqual(['pan'])
    expect(findSensitive('pan abcpe1234f')).toEqual(['pan'])
    expect(findSensitive('pan ABCDE1234F')).toEqual([])
  })

  it('flags a code keyword and ignores pin code', () => {
    expect(findSensitive('otp 482913')).toEqual(['code'])
    expect(findSensitive('The OTP is 482913')).toEqual(['code'])
    expect(findSensitive('Deliver to pin code 560001')).toEqual([])
    expect(findSensitive('Deliver to pin-code 560001')).toEqual([])
    expect(findSensitive('PIN code: 560001')).toEqual([])
    expect(findSensitive('my card is 4111 1111 1111 1111')).toEqual(['card'])
    expect(findSensitive('one time password 123456')).toEqual(['code'])
    expect(findSensitive('one-time password 123456')).toEqual([])
    expect(findSensitive('pin code 560001')).toEqual([])
    expect(findSensitive('the pin is 5600')).toEqual(['code'])
    expect(findSensitive(`otp${' '.repeat(20)}482913`)).toEqual([])
  })

  it('does not check the @label of a mention', () => {
    expect(findSensitive(`use @${CARD} please`, [{ id: 'p1', type: 'product', label: CARD }])).toEqual([])
    expect(findSensitive(`use @${CARD} and ${CARD}`, [{ id: 'p1', type: 'product', label: CARD }])).toEqual(['card'])
  })
})

describe('sensitiveAlert', () => {
  it('names the kinds in a sentence', () => {
    expect(sensitiveAlert(['card'])).toBe('It looks like it has a card number. Kyaloon does not need this in the chat.')
    expect(sensitiveAlert(['card', 'pan'])).toBe('It looks like it has a card number and a PAN. Kyaloon does not need this in the chat.')
    expect(sensitiveAlert(['aadhaar', 'pan', 'code'])).toBe('It looks like it has an Aadhaar number, a PAN, and a one-time code or PIN. Kyaloon does not need this in the chat.')
  })
})
