import { expect, test } from '@playwright/test'
import type { ActOutcome } from '../../src/agent/runtime/bridge'
import type { AriaRead } from './entries/aria-tree'
import { act, contentItems, elements, loadEntry, observe, open } from './support'

// Every string in a reply, at any depth.
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(strings)
  return []
}

function readLines(outcome: ActOutcome): string[] {
  if (outcome.status !== 'ok' || outcome.read === undefined) throw new Error(`${JSON.stringify(outcome)} carries no read`)
  return outcome.read.lines
}

test.describe('secret-inputs.html', () => {
  const secrets = ['LEAK-PASSWORD', 'LEAK-GENERIC', 'LEAK-NONE', 'LEAK-BUTTON', 'LEAK-AREA']

  test('observe shows no secret value whatever role the page gives the field, and a plain value only as the value of its own field', async ({ page }) => {
    await open(page, 'secret-inputs.html')
    const parts = await observe(page)
    const json = JSON.stringify(parts)
    for (const secret of secrets) expect(json, secret).not.toContain(secret)
    const plain = elements(contentItems(parts)).filter((item) => ['Your name', 'Delivery note'].includes(item.name))
    expect(plain.map((item) => item.attrs.value)).toEqual(['LEAK-PLAIN-TEXT', 'LEAK-PLAIN-AREA'])
    expect(strings(parts).filter((text) => text.includes('LEAK-PLAIN'))).toEqual(['LEAK-PLAIN-TEXT', 'LEAK-PLAIN-AREA'])
  })

  test('the aria tree gives no input or text area a text or a string child', async ({ page }) => {
    await loadEntry(page, 'entries/aria-tree.ts')
    await open(page, 'secret-inputs.html')
    const tree: AriaRead = await page.evaluate(() => globalThis.__kyAria.read())
    expect(tree.fields.map((field) => field.role)).toEqual(expect.arrayContaining(['textbox', 'button']))
    expect(tree.fields.filter((field) => field.text !== undefined || field.children !== undefined)).toEqual([])
    expect(tree.strings.filter((text) => text.includes('LEAK'))).toEqual([])
  })
})

test.describe('number-labels.html', () => {
  test('fields with no one-time-code word leave no digit in a label, a button, a link, a heading or a labelledby name, and each field still shows its own value', async ({ page }) => {
    await open(page, 'number-labels.html')
    const parts = await observe(page)
    const items = contentItems(parts)
    const names = elements(items).map((item) => item.name)
    const texts = items.flatMap((item) => (item.kind === 'text' || item.kind === 'heading' ? [item.text] : []))
    expect(names).toEqual(expect.arrayContaining(['Guests', 'Pack', 'Floor', 'Slot']))
    expect(texts).toContain('Rating')
    expect([...names, ...texts].filter((text) => /\d/.test(text))).toEqual([])
    expect(elements(items).map((item) => item.attrs.value).filter((value) => value !== undefined)).toEqual(['7', '3', '9', '2', '4', '6', '8'])

    const lines = readLines(await act(page, { type: 'find_elements', selector: 'button, a, h2, input, textarea' }))
    expect(lines.map((line) => line.replace(/^\d+ /, '').replace(/ value="\d"/, ''))).toEqual([
      'spinbutton "Guests"',
      'textbox ""',
      'textbox ""',
      'button "Pack"',
      'spinbutton ""',
      'link "Floor"',
      'spinbutton ""',
      'heading "Rating"',
      'spinbutton ""',
      'spinbutton ""',
      'button "Slot"',
    ])
  })
})
