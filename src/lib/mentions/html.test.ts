import { describe, expect, it } from 'vitest'
import { htmlForMentions, mentionsFromHtml } from './html'

const SPIKE = '<html><p>Hi <mention text="@Vitamin D3 2000 IU" indicator="@" data-id="p1" data-type="product">@Vitamin D3 2000 IU</mention> </p></html>'

describe('mentionsFromHtml', () => {
  it('reads the spike HTML into one product item', () => {
    expect(mentionsFromHtml(SPIKE)).toEqual([
      { id: 'p1', type: 'product', label: 'Vitamin D3 2000 IU' },
    ])
  })

  it('keeps tags in text order when attributes are not in spike order', () => {
    const html = [
      '<mention data-type="category" data-id="creatine" text="@Creatine">@Creatine</mention>',
      '<mention data-id="p2" text="@Whey" data-type="product">@Whey</mention>',
    ].join(' ')
    expect(mentionsFromHtml(html)).toEqual([
      { id: 'creatine', type: 'category', label: 'Creatine' },
      { id: 'p2', type: 'product', label: 'Whey' },
    ])
  })

  it('drops a tag with a bad type, a missing id, or a label over 300 characters', () => {
    const long = 'A'.repeat(301)
    const html = [
      '<mention text="@Nope" data-id="x" data-type="brand"></mention>',
      '<mention text="@Nope" data-type="product"></mention>',
      `<mention text="@${long}" data-id="p9" data-type="product"></mention>`,
      `<mention text='@Fish oil' data-id="p3" data-type="product"></mention>`,
    ].join('')
    expect(mentionsFromHtml(html)).toEqual([
      { id: 'p3', type: 'product', label: 'Fish oil' },
    ])
  })

  it('builds bubble HTML in mention list order', () => {
    const mentions = [
      { id: 'p2', type: 'product' as const, label: 'Vitamin D3 2000 IU' },
      { id: 'p1', type: 'product' as const, label: 'Vitamin D3' },
    ]
    const text = 'Hi @Vitamin D3 2000 IU and @Vitamin D3'
    expect(mentionsFromHtml(htmlForMentions(text, mentions))).toEqual(mentions)
  })

  it('leaves an empty label as plain text', () => {
    expect(htmlForMentions('hi @ there', [{ id: 'p1', type: 'product', label: '' }])).toBe('hi @ there')
  })

  it('does not mark an @label that sits inside a word', () => {
    const mentions = [{ id: 'p1', type: 'product' as const, label: 'Whey' }]
    const html = htmlForMentions('a@Wheyprotein @Whey', mentions)
    expect(html.startsWith('a@Wheyprotein ')).toBe(true)
    expect(mentionsFromHtml(html)).toEqual(mentions)
  })

  it('keeps a label that contains > and decodes entities once', () => {
    const html = [
      '<mention text="@Omega 3 >1000mg" data-id="p5" data-type="product"></mention>',
      '<mention text="@Caf&#233;" data-id="p6" data-type="product"></mention>',
      '<mention text="@&amp;lt;" data-id="p7" data-type="product"></mention>',
    ].join('')
    expect(mentionsFromHtml(html)).toEqual([
      { id: 'p5', type: 'product', label: 'Omega 3 >1000mg' },
      { id: 'p6', type: 'product', label: 'Café' },
      { id: 'p7', type: 'product', label: '&lt;' },
    ])
  })

  it('decodes the text attribute and strips one leading @', () => {
    const html = '<mention text="@A &amp; B" data-id="p4" data-type="product"></mention>'
    expect(mentionsFromHtml(html)).toEqual([
      { id: 'p4', type: 'product', label: 'A & B' },
    ])
  })

  it('keeps a label of 300 characters', () => {
    const label = 'A'.repeat(300)
    const html = `<mention text="@${label}" data-id="p8" data-type="product"></mention>`
    expect(mentionsFromHtml(html)).toEqual([{ id: 'p8', type: 'product', label }])
  })
})
