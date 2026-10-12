import { expect, test, type Page } from '@playwright/test'
import { z } from 'zod/v4'
import { LocateCall, LocateOutcome, SettleCall, SettleOutcome, type ActBefore, type ActOutcome, type ActRead } from '../../src/agent/runtime/bridge'
import { act, fillCode, observe, open, REF_BASE, refNamed, stubFrames } from './support'

const ActionsState = z.strictObject({
  log: z.array(z.string()),
  adds: z.number(),
  notifies: z.number(),
  hovers: z.number(),
  submits: z.number(),
  changes: z.array(z.string()),
})
type ActionsState = z.infer<typeof ActionsState>

async function locate(page: Page, action: Record<string, unknown>): Promise<LocateOutcome> {
  const call = LocateCall.parse({ action, ref_base: REF_BASE })
  return LocateOutcome.parse(await page.evaluate((input) => globalThis.__ky.locate(input), call))
}

function split(outcome: ActOutcome): { result: Record<string, unknown>; before: ActBefore | undefined } {
  const { before, ...result } = outcome
  return { result, before }
}

function readOf(outcome: ActOutcome): ActRead {
  if (outcome.status !== 'ok' || outcome.read === undefined) throw new Error(`${JSON.stringify(outcome)} carries no read`)
  return outcome.read
}

function rectOf(outcome: LocateOutcome): { x: number; y: number; width: number; height: number } {
  if (!('rect' in outcome)) throw new Error(`${JSON.stringify(outcome)} carries no rect`)
  return outcome.rect
}

function units(read: ActRead): number {
  return read.lines.reduce((sum, line) => sum + line.length, 0)
}

async function refsOf(page: Page, selector: string): Promise<number[]> {
  const read = readOf(await act(page, { type: 'find_elements', selector }))
  return read.lines.map((line) => Number(line.split(' ')[0]))
}

async function actionsState(page: Page): Promise<ActionsState> {
  return ActionsState.parse(await page.evaluate((): unknown => Reflect.get(window, '__state')))
}

async function centerOf(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(selector).boundingBox()
  if (box === null) throw new Error(`${selector} has no box`)
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
}

async function inView(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((query) => {
    const rect = document.querySelector(query)?.getBoundingClientRect()
    return rect !== undefined && rect.top >= 0 && rect.bottom <= window.innerHeight
  }, selector)
}

test.describe('click', () => {
  test('a click on the div ADD fires the pointer and mouse events in order, once, and returns the state before it', async ({ page }) => {
    await open(page, 'actions.html')
    const parts = await observe(page)
    const { result, before } = split(await act(page, { type: 'click', ref: refNamed(parts, 'ADD') }))

    expect(result).toEqual({ status: 'ok', detail: 'method:pointer' })
    expect(before).toEqual({ href: page.url(), stage: 'product' })
    const state = await actionsState(page)
    expect(state.adds).toBe(1)
    expect(state.notifies).toBe(0)
    expect(state.log).toEqual(['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
  })

  test('a selector with match clicks the first .add whose text has the match, not the first .add', async ({ page }) => {
    await open(page, 'actions.html')
    const { result, before } = split(await act(page, { type: 'click', selector: '.add', match: 'ADD' }))

    expect(result).toEqual({ status: 'ok', detail: 'method:pointer' })
    expect(before?.href).toBe(page.url())
    expect(await actionsState(page)).toMatchObject({ adds: 1, notifies: 0 })
  })

  test('a point at the center of ADD clicks it; a point outside the view is point_outside; ref 12 of no document is ref_unknown', async ({ page }) => {
    await open(page, 'actions.html')
    const center = await centerOf(page, '[data-add]')
    expect(split(await act(page, { type: 'click', x: center.x, y: center.y })).result).toEqual({ status: 'ok', detail: 'method:pointer' })
    expect((await actionsState(page)).adds).toBe(1)

    expect(await act(page, { type: 'click', x: 5000, y: 100 })).toEqual({ status: 'not_run', reason: 'point_outside' })
    expect(await act(page, { type: 'click', ref: 12 })).toEqual({ status: 'not_run', reason: 'ref_unknown' })
    expect(await act(page, { type: 'click', selector: '.missing' })).toEqual({ status: 'not_run', reason: 'selector_none' })
    expect(await act(page, { type: 'click', selector: 'div[' })).toEqual({ status: 'not_run', reason: 'selector_none' })
    expect((await actionsState(page)).adds).toBe(1)
  })
})

test.describe('stale refs', () => {
  test('a ref whose element now has another name is ref_stale and does not run, an unchanged element still clicks, and the next observe takes the new name', async ({ page }) => {
    await open(page, 'actions.html')
    const parts = await observe(page)
    const add = refNamed(parts, 'ADD')
    const notify = refNamed(parts, 'Notify me')
    await page.evaluate(() => {
      const control = document.querySelector('[data-add]')
      if (control === null) throw new Error('actions.html has no ADD control')
      control.textContent = 'Remove'
    })

    expect(await act(page, { type: 'click', ref: add })).toEqual({ status: 'not_run', reason: 'ref_stale' })
    expect(await locate(page, { type: 'click', ref: add })).toEqual({ reason: 'ref_stale' })
    expect((await actionsState(page)).adds).toBe(0)
    expect(split(await act(page, { type: 'click', ref: notify })).result).toEqual({ status: 'ok', detail: 'method:pointer' })
    expect((await actionsState(page)).notifies).toBe(1)

    expect(refNamed(await observe(page), 'Remove')).toBe(add)
    expect(split(await act(page, { type: 'click', ref: add })).result).toEqual({ status: 'ok', detail: 'method:pointer' })
    expect((await actionsState(page)).adds).toBe(1)
  })

  test('a ref that find_elements lists with its new name clicks, and a ref past the limit of the list stays ref_stale', async ({ page }) => {
    await open(page, 'actions.html')
    const parts = await observe(page)
    const notify = refNamed(parts, 'Notify me')
    const add = refNamed(parts, 'ADD')
    await page.evaluate(() => {
      const [sold, control] = Array.from(document.querySelectorAll('.variants .add'))
      if (sold === undefined || control === undefined) throw new Error('actions.html has no two add controls')
      sold.textContent = 'Notified'
      control.textContent = 'Remove'
    })

    expect(readOf(await act(page, { type: 'find_elements', selector: '.add', limit: 1 })).lines).toEqual([`${notify} generic "Notified"`])
    expect(split(await act(page, { type: 'click', ref: notify })).result).toEqual({ status: 'ok', detail: 'method:pointer' })
    expect(await act(page, { type: 'click', ref: add })).toEqual({ status: 'not_run', reason: 'ref_stale' })
    expect(await actionsState(page)).toMatchObject({ notifies: 1, adds: 0 })
  })

  test('a name that changes only its digits, as a countdown does, still clicks, and a card that now shows another product is ref_stale', async ({ page }) => {
    await open(page, 'actions.html')
    const labels: Array<[string, string, string]> = [
      ['resend', 'Resend OTP in 0:30', 'Resend OTP in 0:29'],
      ['pay', 'Pay ₹499 in 09:59', 'Pay ₹499 in 09:58'],
      ['card', 'Fast&Up Reload Orange, 20 tablets', 'Gatorade Lemon Sports Drink, 500 ml'],
    ]
    await page.evaluate((buttons) => {
      for (const [id, text] of buttons) {
        const button = document.createElement('button')
        button.type = 'button'
        button.id = id
        button.textContent = text
        button.addEventListener('click', () => {
          button.dataset.clicks = String(Number(button.dataset.clicks ?? 0) + 1)
        })
        document.querySelector('.variants')?.after(button)
      }
    }, labels.map(([id, text]) => [id, text]))
    const parts = await observe(page)
    const [resend, pay, card] = labels.map(([, text]) => refNamed(parts, text))
    await page.evaluate((changes) => {
      for (const [id, text] of changes) {
        const button = document.getElementById(id)
        if (button === null) throw new Error(`actions.html has no #${id}`)
        button.textContent = text
      }
    }, labels.map(([id, , text]) => [id, text]))

    expect(split(await act(page, { type: 'click', ref: resend })).result).toEqual({ status: 'ok', detail: 'method:pointer' })
    expect(split(await act(page, { type: 'click', ref: pay })).result).toEqual({ status: 'ok', detail: 'method:pointer' })
    expect(await act(page, { type: 'click', ref: card })).toEqual({ status: 'not_run', reason: 'ref_stale' })
    expect(await page.evaluate(() => ['resend', 'pay', 'card'].map((id) => document.getElementById(id)?.dataset.clicks ?? '0'))).toEqual(['1', '1', '0'])
  })
})

test.describe('covered.html', () => {
  test('a covered button is covered with the ref of the cover as ref_hint, and a disabled button is disabled; neither runs', async ({ page }) => {
    await open(page, 'covered.html')
    await observe(page)
    const [cover] = await refsOf(page, '.promo')
    expect(cover).toBeGreaterThan(REF_BASE)

    expect(await act(page, { type: 'click', selector: '#apply' })).toEqual({ status: 'not_run', reason: 'covered', ref_hint: cover })
    expect(await act(page, { type: 'click', selector: '#pay' })).toEqual({ status: 'not_run', reason: 'disabled' })
    expect(await page.evaluate(() => (window as Window & { __state?: { applies: number } }).__state?.applies)).toBe(0)
  })

  test('a button with display none is hidden, and a button that moves on every frame is unstable', async ({ page }) => {
    await open(page, 'covered.html')
    expect(await act(page, { type: 'click', selector: '#hidden' })).toEqual({ status: 'not_run', reason: 'hidden' })
    expect(await act(page, { type: 'click', selector: '#moving' })).toEqual({ status: 'not_run', reason: 'unstable' })
  })
})

test.describe('offscreen-drawer.html', () => {
  test('a click on the minus button of a drawer parked off screen runs, with the detail offscreen_target', async ({ page }) => {
    await open(page, 'offscreen-drawer.html')
    const { result, before } = split(await act(page, { type: 'click', selector: '#minus' }))

    expect(result).toEqual({ status: 'ok', detail: 'offscreen_target' })
    expect(before?.href).toBe(page.url())
    await expect(page.locator('#quantity')).toHaveText('1')
    expect(await page.evaluate(() => document.querySelector('#minus')?.getBoundingClientRect().left)).toBeGreaterThanOrEqual(390)
  })
})

test.describe('react-input.html', () => {
  test('input_text into a React 18 controlled input updates the React state', async ({ page }) => {
    await open(page, 'react-input.html')
    await page.locator('#pincode').waitFor()
    const parts = await observe(page)
    const { result, before } = split(await act(page, { type: 'input_text', ref: refNamed(parts, 'Delivery pincode'), text: '560034' }))

    expect(result).toEqual({ status: 'ok' })
    expect(before?.href).toBe(page.url())
    await expect(page.locator('#mirror')).toHaveText('560034')
    await expect(page.locator('#pincode')).toHaveValue('560034')
  })

  test('input_text into an input that the page resets is no_effect, no_change, value_reverted', async ({ page }) => {
    await open(page, 'react-input.html')
    await page.locator('#locked').waitFor()
    const { result, before } = split(await act(page, { type: 'input_text', selector: '#locked', text: 'GIFT2026' }))

    expect(result).toEqual({ status: 'no_effect', reason: 'no_change', detail: 'value_reverted' })
    expect(before?.href).toBe(page.url())
    await expect(page.locator('#locked')).toHaveValue('')
  })
})

test.describe('actions.html: fields and keys', () => {
  test('select_option sets the native select by its visible text and fires change; a missing option is option_missing', async ({ page }) => {
    await open(page, 'actions.html')
    expect(split(await act(page, { type: 'select_option', selector: '#size', option_text: '2 lb' })).result).toEqual({ status: 'ok' })
    await expect(page.locator('#size')).toHaveValue('2 lb')
    expect((await actionsState(page)).changes).toEqual(['2 lb'])

    expect(await act(page, { type: 'select_option', selector: '#size', option_text: '3 lb' })).toEqual({ status: 'not_run', reason: 'option_missing' })
    expect((await actionsState(page)).changes).toEqual(['2 lb'])
  })

  test('input_text into a password field, a search field or a one-time-code field is not_run, field_not_allowed, and types nothing', async ({ page }) => {
    await open(page, 'actions.html')
    await page.evaluate(() => {
      const view = window as Window & { __typed?: number }
      view.__typed = 0
      const form = document.querySelector('#ask')
      for (const [id, type, autocomplete] of [
        ['secret', 'password', ''],
        ['find', 'search', ''],
        ['code', 'text', 'one-time-code'],
      ]) {
        const input = document.createElement('input')
        input.id = id
        input.type = type
        if (autocomplete) input.setAttribute('autocomplete', autocomplete)
        input.addEventListener('input', () => (view.__typed = (view.__typed ?? 0) + 1))
        form?.append(input)
      }
    })
    for (const selector of ['#secret', '#find', '#code']) {
      expect(await act(page, { type: 'input_text', selector, text: '4242' }), selector).toEqual({ status: 'not_run', reason: 'field_not_allowed' })
      await expect(page.locator(selector)).toHaveValue('')
    }
    expect(await page.evaluate(() => (window as Window & { __typed?: number }).__typed)).toBe(0)
  })

  test('an action on the wrong kind of element is not_editable or not_select', async ({ page }) => {
    await open(page, 'actions.html')
    expect(await act(page, { type: 'input_text', selector: '[data-add]', text: 'x' })).toEqual({ status: 'not_run', reason: 'not_editable' })
    expect(await act(page, { type: 'select_option', selector: '#asker', option_text: '2 lb' })).toEqual({ status: 'not_run', reason: 'not_select' })
  })

  test('press_key Enter in a form field submits the form once, and Tab moves the focus to the next field', async ({ page }) => {
    await open(page, 'actions.html')
    expect(split(await act(page, { type: 'press_key', key: 'Enter', selector: '#asker' })).result).toEqual({ status: 'ok' })
    expect((await actionsState(page)).submits).toBe(1)

    expect(split(await act(page, { type: 'press_key', key: 'Tab' })).result).toEqual({ status: 'ok' })
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('question')
    expect((await actionsState(page)).submits).toBe(1)
  })

  test('hover fires mouseover on the target', async ({ page }) => {
    await open(page, 'actions.html')
    expect(split(await act(page, { type: 'hover', selector: '#offers' })).result).toEqual({ status: 'ok' })
    expect((await actionsState(page)).hovers).toBe(1)
  })
})

test.describe('actions.html: scroll and wait', () => {
  test('scroll down by one screen moves scrollY by 90 % of the view height', async ({ page }) => {
    await open(page, 'actions.html')
    const height = await page.evaluate(() => window.innerHeight)
    expect(split(await act(page, { type: 'scroll', direction: 'down', screens: 1 })).result).toEqual({ status: 'ok' })
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - height * 0.9)).toBeLessThanOrEqual(1)
  })

  test('End, PageUp and Home move the window, and a key or a scroll at the edge of the page is no_effect, no_change', async ({ page }) => {
    await open(page, 'actions.html')
    const scrollY = () => page.evaluate(() => window.scrollY)
    const atEnd = () => page.evaluate(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1)
    const height = await page.evaluate(() => window.innerHeight)

    expect(split(await act(page, { type: 'press_key', key: 'End' })).result).toEqual({ status: 'ok' })
    expect(await atEnd()).toBe(true)
    expect(split(await act(page, { type: 'press_key', key: 'End' })).result).toEqual({ status: 'no_effect', reason: 'no_change' })
    expect(split(await act(page, { type: 'scroll', direction: 'down' })).result).toEqual({ status: 'no_effect', reason: 'no_change' })

    const end = await scrollY()
    expect(split(await act(page, { type: 'press_key', key: 'PageUp' })).result).toEqual({ status: 'ok' })
    expect(Math.abs(end - (await scrollY()) - height * 0.9)).toBeLessThanOrEqual(1)

    expect(split(await act(page, { type: 'press_key', key: 'Home' })).result).toEqual({ status: 'ok' })
    expect(await scrollY()).toBe(0)
    expect(split(await act(page, { type: 'press_key', key: 'Home' })).result).toEqual({ status: 'no_effect', reason: 'no_change' })
  })

  test('scroll_to_text brings the Reviews heading into the view, and a missing text is text_not_found', async ({ page }) => {
    await open(page, 'actions.html')
    const reviews = 'section:nth-of-type(3) h2'
    expect(await inView(page, reviews)).toBe(false)
    expect(split(await act(page, { type: 'scroll_to_text', text: 'Reviews' })).result).toEqual({ status: 'ok' })
    expect(await inView(page, reviews)).toBe(true)

    expect(await act(page, { type: 'scroll_to_text', text: 'Never on this page' })).toEqual({ status: 'not_run', reason: 'text_not_found' })
  })

  test('wait_for dom_stable returns ok only after a 1 s mutation burst ends', async ({ page }) => {
    await open(page, 'actions.html')
    await page.evaluate(() => {
      const view = window as Window & { __burstEnd?: number }
      const started = performance.now()
      const timer = setInterval(() => {
        document.body.append(document.createElement('i'))
        if (performance.now() - started < 1000) return
        clearInterval(timer)
        view.__burstEnd = performance.now()
      }, 50)
    })
    const { result, before } = split(await act(page, { type: 'wait_for', dom_stable: true, timeout_ms: 2000 }))

    expect(result).toEqual({ status: 'ok' })
    expect(before?.href).toBe(page.url())
    expect(await page.evaluate(() => (window as Window & { __burstEnd?: number }).__burstEnd)).toBeGreaterThan(0)
  })

  test('wait_for a text that never shows is timeout, wait_expired', async ({ page }) => {
    await open(page, 'actions.html')
    const { result, before } = split(await act(page, { type: 'wait_for', text_visible: 'Never', timeout_ms: 300 }))
    expect(result).toEqual({ status: 'timeout', reason: 'wait_expired' })
    expect(before?.href).toBe(page.url())
  })

  test('wait_for url_contains sees a pushState, and wait_for ref_gone sees a removed element', async ({ page }) => {
    await open(page, 'actions.html')
    await page.evaluate(() => setTimeout(() => history.pushState(null, '', '#cart'), 200))
    expect(split(await act(page, { type: 'wait_for', url_contains: '#cart', timeout_ms: 2000 })).result).toEqual({ status: 'ok' })

    const [offers] = await refsOf(page, '#offers')
    await page.evaluate(() => setTimeout(() => document.querySelector('#offers')?.remove(), 200))
    expect(split(await act(page, { type: 'wait_for', ref_gone: offers, timeout_ms: 2000 })).result).toEqual({ status: 'ok' })
  })

  test('wait_for ref_gone with a ref that this document never gave is not_run, ref_unknown, and a known element that the page hides is gone', async ({ page }) => {
    await open(page, 'actions.html')
    // Ref 12 has no document base, 200001 belongs to document 2, and 300001 is the first ref of this document before any read gives it.
    for (const ref of [12, 200_001, REF_BASE + 1]) {
      expect(await act(page, { type: 'wait_for', ref_gone: ref, timeout_ms: 300 }), String(ref)).toEqual({ status: 'not_run', reason: 'ref_unknown' })
    }
    const [offers] = await refsOf(page, '#offers')
    expect(offers).toBe(REF_BASE + 1)
    expect(split(await act(page, { type: 'wait_for', ref_gone: offers, timeout_ms: 300 })).result).toEqual({ status: 'timeout', reason: 'wait_expired' })
    await page.evaluate(() => setTimeout(() => document.querySelector<HTMLElement>('#offers')?.style.setProperty('display', 'none'), 200))
    expect(split(await act(page, { type: 'wait_for', ref_gone: offers, timeout_ms: 2000 })).result).toEqual({ status: 'ok' })
  })
})

test.describe('sheet.html: a locked page under an open sheet', () => {
  test('scroll, PageDown, End, PageUp and Home move the sheet and leave the locked page where it is, and a scroll past the end is no_effect', async ({ page }) => {
    await open(page, 'sheet.html')
    const sheetTop = () => page.evaluate(() => document.getElementById('sheet')?.scrollTop ?? -1)
    const sheetAtEnd = () =>
      page.evaluate(() => {
        const sheet = document.getElementById('sheet')
        return sheet !== null && sheet.scrollTop + sheet.clientHeight >= sheet.scrollHeight - 1
      })
    const pageTop = () => page.evaluate(() => window.scrollY)

    expect(split(await act(page, { type: 'scroll', direction: 'down' })).result).toEqual({ status: 'ok' })
    const afterScroll = await sheetTop()
    expect(afterScroll).toBeGreaterThan(100)
    expect(await pageTop()).toBe(0)

    expect(split(await act(page, { type: 'press_key', key: 'PageDown' })).result).toEqual({ status: 'ok' })
    expect(await sheetTop()).toBeGreaterThan(afterScroll)

    expect(split(await act(page, { type: 'press_key', key: 'End' })).result).toEqual({ status: 'ok' })
    expect(await sheetAtEnd()).toBe(true)
    expect(split(await act(page, { type: 'scroll', direction: 'down' })).result).toEqual({ status: 'no_effect', reason: 'no_change' })
    expect(split(await act(page, { type: 'press_key', key: 'End' })).result).toEqual({ status: 'no_effect', reason: 'no_change' })

    expect(split(await act(page, { type: 'press_key', key: 'PageUp' })).result).toEqual({ status: 'ok' })
    expect(await sheetAtEnd()).toBe(false)

    expect(split(await act(page, { type: 'press_key', key: 'Home' })).result).toEqual({ status: 'ok' })
    expect(await sheetTop()).toBe(0)
    expect(await pageTop()).toBe(0)
  })
})

test.describe('actions.html: reads', () => {
  test('get_text gives lines of at most 300 units, at most 6,000 units in all, wraps a long paragraph, and counts the cut units', async ({ page }) => {
    await open(page, 'actions.html')
    const paragraph = 'Paragraph 0: ' + Array.from({ length: 70 }, () => 'powder').join(' ')
    await page.evaluate((first) => {
      const section = document.createElement('section')
      for (let index = 0; index < 40; index++) {
        const line = document.createElement('p')
        line.textContent = index === 0 ? first : `Paragraph ${index}: ` + 'whey '.repeat(80)
        section.append(line)
      }
      document.body.append(section)
    }, paragraph)
    const outcome = await act(page, { type: 'get_text' })
    const read = readOf(outcome)

    expect(read.kind).toBe('text')
    expect(split(outcome).before?.href).toBe(page.url())
    expect(read.lines.slice(0, 2)).toEqual(['Example Store', 'Example Whey Protein, Chocolate, 2 lb'])
    for (const line of read.lines) expect(line.length).toBeLessThanOrEqual(300)
    expect(units(read)).toBeLessThanOrEqual(6000)
    expect(units(read)).toBeGreaterThan(5700)
    expect(read.truncated).toBeGreaterThan(5000)
    const start = read.lines.findIndex((line) => line.startsWith('Paragraph 0: '))
    expect(read.lines.slice(start, start + 2).join(' ')).toBe(paragraph)
  })

  test('get_text of a target reads that element, and max_chars cuts the read and counts each cut unit', async ({ page }) => {
    await open(page, 'actions.html')
    expect(readOf(await act(page, { type: 'get_text', selector: 'section' }))).toEqual({
      kind: 'text',
      lines: [
        'Product Details',
        'Example Whey Protein gives 24 g of protein per scoop. Mix one scoop with 200 ml of water or milk after a workout.',
        'Store in a cool and dry place. Close the lid after use.',
      ],
      truncated: 0,
    })
    expect(readOf(await act(page, { type: 'get_text', selector: 'section', max_chars: 100 }))).toEqual({
      kind: 'text',
      lines: ['Product Details', 'Example Whey Protein gives 24 g of protein per scoop. Mix one scoop with 200 ml of w…'],
      truncated: 84,
    })
  })

  test('find_elements lists the role, name and ref of each button, and that ref clicks the button', async ({ page }) => {
    await open(page, 'actions.html')
    const read = readOf(await act(page, { type: 'find_elements', selector: 'button' }))
    expect(read.kind).toBe('elements')
    expect(read.lines).toHaveLength(1)
    expect(read.lines[0]).toMatch(/^3\d{5} button "Send"$/)

    expect(split(await act(page, { type: 'click', ref: Number(read.lines[0]?.split(' ')[0]) })).result).toEqual({ status: 'ok', detail: 'method:pointer' })
    expect((await actionsState(page)).submits).toBe(1)

    const notify = readOf(await act(page, { type: 'find_elements', selector: '.add', match: 'notify' }))
    expect(notify.lines.map((line) => line.replace(/^3\d{5} /, ''))).toEqual(['generic "Notify me"'])
  })

  test('get_page_info gives five lines: url, title, view size, page size and scroll position', async ({ page }) => {
    await open(page, 'actions.html')
    const size = await page.evaluate(() => `${document.documentElement.scrollWidth}x${document.documentElement.scrollHeight}`)
    expect(readOf(await act(page, { type: 'get_page_info' }))).toEqual({
      kind: 'page_info',
      lines: [`url=${page.url()}`, 'title=Example Whey Protein 2 lb', 'viewport=390x664', `page=${size}`, 'scroll=0,0'],
      truncated: 0,
    })
  })

  test('scroll_and_collect reads the page down to its end once and stops there', async ({ page }) => {
    await open(page, 'actions.html')
    const steps = await page.evaluate(() => Math.ceil((document.documentElement.scrollHeight - window.innerHeight) / (window.innerHeight * 0.9)))
    const outcome = await act(page, { type: 'scroll_and_collect', direction: 'down', max_scrolls: 20 })
    const read = readOf(outcome)

    expect(read.kind).toBe('collect')
    expect(split(outcome).result).toMatchObject({ status: 'ok', detail: `scrolls:${steps}` })
    expect(steps).toBeLessThan(20)
    expect(read.lines.slice(0, 2)).toEqual(['Example Store', 'Example Whey Protein, Chocolate, 2 lb'])
    expect(read.lines.at(-1)).toBe('End of the page')
    expect(new Set(read.lines).size).toBe(read.lines.length)
    expect(await page.evaluate(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1)).toBe(true)
  })
})

test.describe('seo-heading.html: reads', () => {
  test('get_text drops an icon glyph, but keeps a quantity 1, a lone ₹, a size letter, the − and + of a plain stepper, and a split %', async ({ page }) => {
    await open(page, 'seo-heading.html')
    const lines = readOf(await act(page, { type: 'get_text' })).lines
    expect(lines).toContain('Delivery in 8 minutes')
    expect(lines).not.toContain('œ')
    expect(lines).not.toContain('!')

    await page.evaluate(() => {
      const bar = document.querySelector('.add-bar')
      if (bar === null) throw new Error('seo-heading.html has no add bar')
      bar.innerHTML = '<div style="display:flex;gap:8px"><div>₹</div><div>4,407</div><div>M</div><div>1</div></div><div style="display:flex;gap:8px"><div>−</div><div>2</div><div>+</div><div>20</div><div>%</div></div>'
    })
    const kept = readOf(await act(page, { type: 'get_text' })).lines
    expect(kept).toEqual(expect.arrayContaining(['₹', '4,407', 'M', '1', '−', '2', '+', '20', '%']))
    expect(kept).not.toContain('œ')
    expect(kept).not.toContain('!')
  })
})

test.describe('login-otp.html: secrets in reads', () => {
  test('after the page fills the code 1234, find_elements shows {{secret}} for each code box, and the other reads stay as they were', async ({ page }) => {
    await open(page, 'login-otp.html')
    const reads = [{ type: 'get_readable' }, { type: 'extract', query: 'code' }, { type: 'get_text' }]
    const empty: ActRead[] = []
    for (const action of reads) empty.push(readOf(await act(page, action)))
    await fillCode(page, '1234')

    const found = readOf(await act(page, { type: 'find_elements', selector: 'input' }))
    expect(found.lines.map((line) => line.replace(/^3\d{5} /, ''))).toEqual([
      'textbox "Mobile number" value="9876543210"',
      'textbox "Enter OTP" value="{{secret}}"',
      'textbox "" value="{{secret}}"',
      'textbox "" value="{{secret}}"',
      'textbox "" value="{{secret}}"',
      'textbox "Password"',
    ])
    for (const [index, action] of reads.entries()) {
      expect(empty[index]?.lines.length, action.type).toBeGreaterThan(0)
      expect(readOf(await act(page, action)), action.type).toEqual(empty[index])
    }
  })
})

test.describe('payment-frame.html', () => {
  test('the payment hosts of the last observe decide the stage before an action and at the end of settle', async ({ page }) => {
    await stubFrames(page)
    await open(page, 'payment-frame.html')
    const scroll = { type: 'scroll', direction: 'down', screens: 1 }
    const settleStage = async (): Promise<string> =>
      SettleOutcome.parse(await page.evaluate((call) => globalThis.__ky.settle(call), SettleCall.parse({ action: scroll, poll_ms: 100, quiet_ms: 300, cap_ms: 2000 }))).stage

    expect((await observe(page, { payment_hosts: ['razorpay.com'] })).stage).toBe('payment')
    expect((await act(page, scroll)).before?.stage).toBe('payment')
    expect(await settleStage()).toBe('payment')

    expect((await observe(page)).stage).not.toBe('payment')
    expect((await act(page, scroll)).before?.stage).not.toBe('payment')
    expect(await settleStage()).not.toBe('payment')
  })
})

test.describe('locate', () => {
  test('locate gives the rect of a target in the view, the rect of a far target where it is without a scroll, and the reason of a target it cannot find', async ({ page }) => {
    await open(page, 'actions.html')
    const parts = await observe(page)
    const box = await page.locator('[data-add]').boundingBox()
    const located = await locate(page, { type: 'click', ref: refNamed(parts, 'ADD') })
    expect(rectOf(located)).toEqual({ x: box?.x, y: box?.y, width: box?.width, height: box?.height })

    const reviews = await locate(page, { type: 'click', selector: 'section:nth-of-type(3) h2' })
    expect(rectOf(reviews).y).toBeGreaterThan(664)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)

    expect(await locate(page, { type: 'click', ref: 12 })).toEqual({ reason: 'ref_unknown' })
    expect(await locate(page, { type: 'click', selector: '.missing' })).toEqual({ reason: 'selector_none' })
    expect(await locate(page, { type: 'click', x: 5000, y: 10 })).toEqual({ reason: 'point_outside' })
  })

  test('input_text into a far password field is field_not_allowed, and neither act nor locate scrolls the page', async ({ page }) => {
    await open(page, 'login-otp.html')
    await page.evaluate(() => {
      const spacer = document.createElement('div')
      spacer.style.height = '1500px'
      document.querySelector('.password-login')?.before(spacer)
    })
    const action = { type: 'input_text', selector: '#password', text: 'hunter3' }
    const scrollY = () => page.evaluate(() => window.scrollY)

    expect(await act(page, action)).toEqual({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await scrollY()).toBe(0)
    expect(rectOf(await locate(page, action)).y).toBeGreaterThan(664)
    expect(await scrollY()).toBe(0)
    await expect(page.locator('#password')).toHaveValue('hunter2')
  })
})

test.describe('actions of a later phase', () => {
  test('execute_js, get_cookies and new_tab are not_run, not_sent, phase_unavailable', async ({ page }) => {
    await open(page, 'actions.html')
    for (const action of [{ type: 'execute_js', script: 'document.title = "changed"' }, { type: 'get_cookies' }, { type: 'new_tab', url: 'https://blinkit.com/' }]) {
      expect(await act(page, action)).toEqual({ status: 'not_run', reason: 'not_sent', detail: 'phase_unavailable' })
    }
    expect(await page.title()).toBe('Example Whey Protein 2 lb')
  })
})
