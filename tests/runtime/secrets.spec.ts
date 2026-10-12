import { expect, test } from '@playwright/test'
import type { AriaRead } from './entries/aria-tree'
import { contentItems, elements, loadEntry, observe, open } from './support'

// Every string in a reply, at any depth.
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(strings)
  return []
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
