import { describe, expect, it } from 'vitest'
import { canStartMention, checkDraft, counterLabel } from './draft'

const WHEY = '<mention text="@Whey" indicator="@" data-id="p2" data-type="product">@Whey</mention>'
const html = (body: string) => `<html>\n<p>${body}</p>\n</html>`

describe('checkDraft', () => {
  it('does nothing for an empty or blank draft', () => {
    expect(checkDraft('   ', html(''))).toEqual({ kind: 'empty' })
  })

  it('blocks a draft over 8,000 characters', () => {
    expect(checkDraft('a'.repeat(8001), html(''))).toEqual({ kind: 'too_long', message: 'Messages can have 8,000 characters at most' })
    expect(checkDraft('a'.repeat(8000), html('')).kind).toBe('send')
  })

  it('sends the trimmed text and the mentions', () => {
    expect(checkDraft('  Is @Whey good?  ', html(`Is ${WHEY} good?`))).toEqual({
      kind: 'send',
      text: 'Is @Whey good?',
      mentions: [{ id: 'p2', type: 'product', label: 'Whey' }],
    })
  })

  it('asks before it sends a card number', () => {
    expect(checkDraft('my card is 4111 1111 1111 1111', html('my card is 4111 1111 1111 1111'))).toEqual({
      kind: 'confirm',
      title: 'Send this message?',
      body: 'It looks like it has a card number. Kyaloon does not need this in the chat.',
      text: 'my card is 4111 1111 1111 1111',
      mentions: [],
    })
  })
})

describe('canStartMention', () => {
  it('allows up to 9 mentions in the field and stops at 10', () => {
    const tags = (count: number) => Array.from({ length: count }, (_, index) =>
      `<mention text="@P${index}" indicator="@" data-id="p${index}" data-type="product">@P${index}</mention>`).join(' ')
    expect(canStartMention(html(tags(9)))).toBe(true)
    expect(canStartMention(html(tags(10)))).toBe(false)
  })
})

describe('counterLabel', () => {
  it('shows nothing below 7,500 characters', () => {
    expect(counterLabel(7499)).toBeNull()
  })

  it('shows the count from 7,500 on', () => {
    expect(counterLabel(7500)).toBe('7,500 / 8,000')
    expect(counterLabel(8123)).toBe('8,123 / 8,000')
  })
})
