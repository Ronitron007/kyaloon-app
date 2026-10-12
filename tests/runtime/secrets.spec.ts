import { expect, test, type Page } from '@playwright/test'
import { SettleCall, SettleOutcome, type ActOutcome } from '../../src/agent/runtime/bridge'
import type { AriaRead } from './entries/aria-tree'
import { act, contentItems, elements, fillCode, loadEntry, observe, open, refNamed } from './support'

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

async function settle(page: Page, action: Record<string, unknown>): Promise<SettleOutcome> {
  const call = SettleCall.parse({ action, poll_ms: 50, quiet_ms: 100, cap_ms: 300 })
  return SettleOutcome.parse(await page.evaluate((input) => globalThis.__ky.settle(input), call))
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
    expect(await act(page, { type: 'select_option', selector: '#exp-below-fold', option_text: '08/30' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('#exp-below-fold')).toBe('0729')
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

test.describe('secret-editable.html', () => {
  const codes = ['4821', '5590', '7355', '9064']
  const withCode = (texts: string[]): string[] => texts.filter((text) => codes.some((code) => text.includes(code)))

  test('observe masks each secret editable element as {{secret}} whatever role the page gives it, and a plain editable element and a text area show their text as their value', async ({ page }) => {
    await open(page, 'secret-editable.html')
    const parts = await observe(page)
    const fields = elements(contentItems(parts)).filter((item) => item.attrs.field !== undefined)
    expect(fields.map((item) => [item.role, item.name, item.attrs.field, item.attrs.value])).toEqual([
      ['textbox', 'Enter OTP', 'otp', '{{secret}}'],
      ['textbox', '', 'otp', '{{secret}}'],
      ['button', '', 'otp', '{{secret}}'],
      ['textbox', 'Delivery note', 'other', 'Leave at the door 7731'],
      ['textbox', 'Gift message', 'other', 'Happy birthday'],
    ])
    expect(withCode(strings(parts))).toEqual([])
  })

  test('get_text by selector and by ref, get_readable, extract, find_elements and scroll_and_collect show no digit of a code, and a field line shows its role, name and masked value', async ({ page }) => {
    await open(page, 'secret-editable.html')
    const ref = refNamed(await observe(page), 'Enter OTP')
    const found = await act(page, { type: 'find_elements', selector: '[contenteditable], textarea, span, p' })
    const pageText = await act(page, { type: 'get_text' })
    const reads = [
      pageText,
      await act(page, { type: 'get_text', ref }),
      await act(page, { type: 'get_text', selector: '#code-box' }),
      await act(page, { type: 'get_text', selector: '#code-digits' }),
      await act(page, { type: 'get_text', selector: '#pay' }),
      await act(page, { type: 'get_readable' }),
      await act(page, { type: 'extract', query: 'code' }),
      await act(page, { type: 'extract', query: 'verify your number' }),
      await act(page, { type: 'scroll_and_collect', direction: 'down', max_scrolls: 1 }),
      found,
    ]
    expect(withCode(strings(reads))).toEqual([])
    expect(readLines(pageText)).toEqual(['Verify your number', 'Enter OTP', 'Delivery note', 'Hint'])
    expect(readLines(found).map((line) => line.replace(/^\d+ /, ''))).toEqual([
      'paragraph "Enter OTP"',
      'textbox "Enter OTP" value="{{secret}}"',
      'textbox "" value="{{secret}}"',
      'generic ""',
      'button "" value="{{secret}}"',
      'textbox "Delivery note" value="Leave at the door 7731"',
      'textbox "Gift message" value="Happy birthday"',
      'paragraph "Hint"',
      'none "" value="{{secret}}"',
    ])
  })

  test('a right guess and a wrong guess of a code give the same reply from a selector match, wait_for text_visible, expect appears and scroll_to_text', async ({ page }) => {
    await open(page, 'secret-editable.html')
    for (const guess of [...codes, '0000']) {
      expect(await act(page, { type: 'find_elements', selector: '[contenteditable], span', match: guess }), guess).toMatchObject({ status: 'ok', read: { kind: 'elements', lines: [], truncated: 0 } })
      expect(await act(page, { type: 'click', selector: '[contenteditable], span', match: guess }), guess).toMatchObject({ status: 'not_run', reason: 'selector_none' })
      expect(await act(page, { type: 'wait_for', text_visible: guess, timeout_ms: 100 }), guess).toMatchObject({ status: 'timeout', reason: 'wait_expired' })
      expect((await settle(page, { type: 'press_key', key: 'Escape', expect: { kind: 'appears', text: guess } })).result, guess).toBe('expect_failed')
      expect(await act(page, { type: 'scroll_to_text', text: guess }), guess).toMatchObject({ status: 'not_run', reason: 'text_not_found' })
    }
    expect(await act(page, { type: 'wait_for', text_visible: 'Enter OTP', timeout_ms: 100 })).toMatchObject({ status: 'ok' })
    expect((await settle(page, { type: 'press_key', key: 'Escape', expect: { kind: 'appears', text: 'Enter OTP' } })).result).toBe('ok')
    expect(await act(page, { type: 'scroll_to_text', text: 'Enter OTP' })).toMatchObject({ status: 'ok' })
    expect(readLines(await act(page, { type: 'find_elements', selector: 'p, [contenteditable]', match: 'Enter OTP' })).map((line) => line.replace(/^\d+ /, ''))).toEqual([
      'paragraph "Enter OTP"',
      'textbox "Enter OTP" value="{{secret}}"',
    ])
  })
})

test.describe('no secret value in any reply', () => {
  const fixtures: Array<{
    file: string
    fields: string[]
    guesses: string[]
    // Word bounds: a short value such as 07 also occurs inside a ref number.
    leaks: RegExp
    query: string
  }> = [
    {
      file: 'secret-inputs.html',
      fields: ['#password', '[name=otp]', '[name=password]'],
      guesses: ['LEAK-PASSWORD', 'LEAK-GENERIC', 'LEAK-NONE', 'LEAK-BUTTON', 'LEAK-AREA'],
      leaks: /LEAK-(?:PASSWORD|GENERIC|NONE|BUTTON|AREA)/,
      query: 'secret inputs',
    },
    {
      file: 'expiry-select.html',
      fields: ['[name=exp-month]', '[name=exp-year]', '#exp-text', '#exp-below-fold'],
      guesses: ['07', '2029', '07/29', '08/30'],
      leaks: /\b(?:01|07|12|2028|2029|0729|0830)\b|07\/29|08\/30/,
      query: 'card expiry',
    },
    {
      file: 'secret-editable.html',
      fields: ['#otp', '#code-box', '#code-digits', '#pay', '#hint'],
      guesses: ['4821', '5590', '7355', '9064'],
      leaks: /\b(?:4821|5590|7355|9064)\b/,
      query: 'verify your number',
    },
  ]

  for (const { file, fields, guesses, leaks, query } of fixtures) {
    test(`${file}: observe, every read and every oracle leave no secret in the replies`, async ({ page }) => {
      await open(page, file)
      const replies: unknown[] = [await observe(page)]
      replies.push(await act(page, { type: 'get_text' }))
      for (const selector of fields) replies.push(await act(page, { type: 'get_text', selector }))
      replies.push(await act(page, { type: 'get_readable' }))
      replies.push(await act(page, { type: 'find_elements', selector: '*', limit: 50 }))
      replies.push(await act(page, { type: 'get_page_info' }))
      replies.push(await act(page, { type: 'extract', query }))
      replies.push(await act(page, { type: 'scroll_and_collect', direction: 'down', max_scrolls: 2 }))
      for (const guess of guesses) {
        replies.push(await act(page, { type: 'find_elements', selector: '*', match: guess }))
        replies.push(await act(page, { type: 'wait_for', text_visible: guess, timeout_ms: 100 }))
        replies.push(await act(page, { type: 'scroll_to_text', text: guess }))
        replies.push(await settle(page, { type: 'press_key', key: 'Escape', expect: { kind: 'appears', text: guess } }))
      }
      replies.push(await observe(page))
      expect(JSON.stringify(replies).match(leaks), file).toBeNull()
    })
  }
})

test.describe('a page whose body is contenteditable', () => {
  test('still gives its text to observe and get_text', async ({ page }) => {
    await open(page, 'secret-editable.html')
    await page.evaluate(() => document.body.setAttribute('contenteditable', 'true'))
    expect(contentItems(await observe(page))).toContainEqual({ kind: 'heading', level: 1, text: 'Verify your number' })
    expect(readLines(await act(page, { type: 'get_text' }))).toEqual(['Verify your number', 'Enter OTP', 'Delivery note', 'Hint'])
  })
})

test.describe('pincode-box.html', () => {
  test('a six-digit box whose placeholder says 6 digit PIN is a pincode that input_text fills, and the UPI PIN box next to it stays refused', async ({ page }) => {
    await open(page, 'pincode-box.html')
    const boxes = elements(contentItems(await observe(page)))
      .filter((item) => item.attrs.field !== undefined)
      .map((item) => [item.name, item.attrs.field, item.attrs.value])
    expect(boxes).toEqual([
      ['Deliver to', 'pincode', ''],
      ['Enter UPI PIN', 'upi_pin', ''],
    ])
    expect(await act(page, { type: 'input_text', selector: '#pin', text: '560034' })).toMatchObject({ status: 'ok' })
    expect(await page.inputValue('#pin')).toBe('560034')
    expect(await act(page, { type: 'input_text', selector: '#upi', text: '123456' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('#upi')).toBe('')
  })
})
