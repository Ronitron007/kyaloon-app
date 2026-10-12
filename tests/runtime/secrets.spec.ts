import { expect, test } from '@playwright/test'
import type { ActOutcome } from '../../src/agent/runtime/bridge'
import type { AriaRead } from './entries/aria-tree'
import { act, contentItems, elements, fillCode, loadEntry, observe, open } from './support'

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

test.describe('expiry-select.html', () => {
  const expiry = ['[name=exp-month]', '[name=exp-year]']

  test('observe masks the expiry selects and the MM/YY box as {{secret}} with no option list, keeps the label name, and a plain select keeps its options', async ({ page }) => {
    await open(page, 'expiry-select.html')
    const parts = await observe(page)
    const cards = elements(contentItems(parts)).filter((item) => item.attrs.field === 'card')
    expect(cards.map((item) => [item.role, item.name, item.attrs.value, item.attrs.options, item.options])).toEqual([
      ['combobox', 'Expiry', '{{secret}}', undefined, []],
      ['combobox', '', '{{secret}}', undefined, []],
      ['textbox', 'Valid thru', '{{secret}}', undefined, []],
    ])
    expect(strings(parts).filter((text) => /\d/.test(text))).toEqual([])
    const slot = elements(contentItems(parts)).find((item) => item.name === 'Delivery slot')
    expect(slot?.attrs).toEqual({ value: 'Evening', field: 'other', options: 2 })
    expect(slot?.options).toEqual([
      { text: 'Morning', selected: false },
      { text: 'Evening', selected: true },
    ])

    await page.evaluate(() => {
      for (const select of document.querySelectorAll('select[autocomplete^="cc-exp"]')) if (select instanceof HTMLSelectElement) select.selectedIndex = 0
    })
    const placeholders = elements(contentItems(await observe(page))).filter((item) => item.attrs.field === 'card')
    expect(placeholders.map((item) => item.attrs.value)).toEqual(['', '', '{{secret}}'])
  })

  test('select_option into an expiry select is field_not_allowed, changes nothing and scrolls nothing, and the delivery slot still selects', async ({ page }) => {
    await open(page, 'expiry-select.html')
    expect(await act(page, { type: 'select_option', selector: '#exp-far', option_text: '08/30' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('#exp-far')).toBe('0729')
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    expect(await act(page, { type: 'select_option', selector: '[name=exp-month]', option_text: '12' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('[name=exp-month]')).toBe('07')
    expect(await act(page, { type: 'select_option', selector: '[name=slot]', option_text: 'Morning' })).toMatchObject({ status: 'ok' })
    expect(await page.inputValue('[name=slot]')).toBe('a')
  })

  test('an arrow key on an expiry select is field_not_allowed and the choice stays, and an arrow key on the delivery slot still steps it', async ({ page }) => {
    await open(page, 'expiry-select.html')
    expect(await act(page, { type: 'press_key', key: 'ArrowDown', selector: '[name=exp-month]' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await act(page, { type: 'press_key', key: 'ArrowRight', selector: '[name=exp-year]' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await Promise.all(expiry.map((selector) => page.inputValue(selector)))).toEqual(['07', '2029'])
    expect(await act(page, { type: 'press_key', key: 'ArrowUp', selector: '[name=slot]' })).toMatchObject({ status: 'ok' })
    expect(await page.inputValue('[name=slot]')).toBe('a')
  })
})

test.describe('login-otp.html: keys on secret fields', () => {
  test('Backspace in the password field is field_not_allowed and deletes nothing, Enter in it still runs, and Backspace with no target while a code box has focus is field_not_allowed', async ({ page }) => {
    await open(page, 'login-otp.html')
    expect(await act(page, { type: 'press_key', key: 'Backspace', selector: '#password' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await act(page, { type: 'press_key', key: 'Delete', selector: '#password' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('#password')).toBe('hunter2')
    expect(await act(page, { type: 'press_key', key: 'Enter', selector: '#password' })).toMatchObject({ status: 'ok' })

    await fillCode(page, '1234')
    await page.evaluate(() => document.querySelector<HTMLInputElement>('.otp input')?.focus())
    expect(await act(page, { type: 'press_key', key: 'Backspace' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('.otp input')).toBe('1')
  })

  test('Backspace in a plain field still deletes the character before the caret', async ({ page }) => {
    await open(page, 'actions.html')
    expect(await act(page, { type: 'input_text', selector: '#asker', text: 'Asha' })).toMatchObject({ status: 'ok' })
    expect(await act(page, { type: 'press_key', key: 'Backspace', selector: '#asker' })).toMatchObject({ status: 'ok' })
    expect(await page.inputValue('#asker')).toBe('Ash')
  })
})
