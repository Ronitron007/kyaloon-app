import { expect, test, type Page } from '@playwright/test'
import type { Action } from '../../src/agent/agent-contracts'
import { ActOutcome, type ActCall, type ObservationItemPart, type ObserveParts } from '../../src/agent/runtime/bridge'
import { FIXTURE_ORIGIN, actPage, gotoFixture, loadTestBundle, locatePage, observePage, openFixture } from './helpers'

type ElementItem = Extract<ObservationItemPart, { kind: 'element' }>

const REF_BASE = 30_000_000
const observeCall = { ref_base: REF_BASE, payment_hosts: [] }

function act(page: Page, action: Action, index: 0 | 1 | 2 | 3 = 0): Promise<ActOutcome> {
  return actPage(page, { index, action, ref_base: REF_BASE, payment_hosts: [] })
}

function elements(parts: ObserveParts): ElementItem[] {
  const items = [...parts.blocking.flatMap((layer) => layer.items), ...('items' in parts.content ? parts.content.items : [])]
  return items.filter((item): item is ElementItem => item.kind === 'element')
}

async function refNamed(page: Page, name: string): Promise<number> {
  const found = elements(await observePage(page, observeCall)).find((item) => item.name === name)
  if (found === undefined) throw new Error(`no element item named ${name}`)
  return found.ref
}

function pageValue<T>(page: Page, name: string): Promise<T> {
  return page.evaluate((key) => Reflect.get(window, key) as T, name)
}

function readLines(outcome: ActOutcome): string[] {
  if (outcome.read === undefined) throw new Error(`the outcome has no read: ${JSON.stringify(outcome)}`)
  return outcome.read.lines
}

function units(lines: readonly string[]): number {
  return lines.reduce((sum, line) => sum + line.length, 0)
}

async function centerOf(page: Page, selector: string): Promise<{ x: number; y: number }> {
  return page.evaluate((css) => {
    const rect = document.querySelector(css)?.getBoundingClientRect()
    if (rect === undefined) throw new Error(`no element ${css}`)
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  }, selector)
}

function scrollPosition(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }))
}

function inViewport(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((css) => {
    const rect = document.querySelector(css)?.getBoundingClientRect()
    return rect !== undefined && rect.top >= 0 && rect.bottom <= window.innerHeight
  }, selector)
}

test.describe('targets and click', () => {
  test('a click on a div ADD runs the pointer and mouse events in order and records the state before', async ({ page }) => {
    await openFixture(page, 'actions')
    const ref = await refNamed(page, 'ADD')
    const outcome = await act(page, { type: 'click', ref })
    expect(outcome).toEqual({ status: 'ok', detail: 'method:pointer', before: { href: `${FIXTURE_ORIGIN}/actions.html`, stage: 'product' } })
    expect(await pageValue<number>(page, 'addCount')).toBe(1)
    expect(await pageValue<string[]>(page, 'events')).toEqual(['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
  })

  test('a selector with match takes the first element whose visible text holds the match', async ({ page }) => {
    await openFixture(page, 'actions')
    const outcome = await act(page, { type: 'click', selector: '.add', match: 'ADD' })
    expect(outcome.status).toBe('ok')
    expect(await pageValue<number>(page, 'addCount')).toBe(1)
    expect(await act(page, { type: 'click', selector: '.add', match: 'Notify me' })).toMatchObject({ status: 'not_run', reason: 'selector_none' })
    expect(await act(page, { type: 'click', selector: '.missing' })).toMatchObject({ status: 'not_run', reason: 'selector_none' })
  })

  test('a point hits the element under it, and a point outside the viewport is refused', async ({ page }) => {
    await openFixture(page, 'actions')
    const center = await centerOf(page, '#add')
    expect((await act(page, { type: 'click', ...center })).status).toBe('ok')
    expect(await pageValue<number>(page, 'addCount')).toBe(1)
    expect(await act(page, { type: 'click', x: 5000, y: 10 })).toMatchObject({ status: 'not_run', reason: 'point_outside' })
  })

  test('a click on a fully visible element does not scroll the page', async ({ page }) => {
    await openFixture(page, 'actions')
    await page.evaluate(() => window.scrollTo(0, 40))
    const start = await scrollPosition(page)
    expect(start.y).toBe(40)
    expect((await act(page, { type: 'click', selector: '#add' })).status).toBe('ok')
    expect(await scrollPosition(page)).toEqual(start)
  })

  test('the click events land on the center of the visible part of the element', async ({ page }) => {
    await openFixture(page, 'actions')
    expect((await act(page, { type: 'click', selector: '#add' })).status).toBe('ok')
    expect((await act(page, { type: 'click', selector: '#peek' })).status).toBe('ok')
    const centers = await page.evaluate(() =>
      ['add', 'peek'].map((id) => {
        const rect = document.getElementById(id)?.getBoundingClientRect()
        if (rect === undefined) throw new Error(`no #${id}`)
        const top = Math.max(rect.top, 0)
        const bottom = Math.min(rect.bottom, window.innerHeight)
        return { id, x: (Math.max(rect.left, 0) + Math.min(rect.right, window.innerWidth)) / 2, y: (top + bottom) / 2, elementY: (rect.top + rect.bottom) / 2 }
      }),
    )
    const clicks = await pageValue<{ id: string; x: number; y: number }[]>(page, 'clicks')
    expect(clicks.map((click) => click.id)).toEqual(['add', 'peek'])
    const peek = centers[1]
    // The card peeks from the bottom edge, so the center of its visible part is not its center.
    expect(Math.abs((peek?.y ?? 0) - (peek?.elementY ?? 0))).toBeGreaterThan(50)
    // WebKit gives whole pixels for the coordinates of a mouse event, so a click can be up to 1 pixel off the center.
    clicks.forEach((click, index) => {
      expect(Math.abs(click.x - (centers[index]?.x ?? -1))).toBeLessThan(1)
      expect(Math.abs(click.y - (centers[index]?.y ?? -1))).toBeLessThan(1)
    })
  })

  test('a ref without the document base matches nothing', async ({ page }) => {
    await openFixture(page, 'actions')
    await observePage(page, observeCall)
    expect(await act(page, { type: 'click', ref: 12 })).toMatchObject({ status: 'not_run', reason: 'ref_unknown' })
    expect(await pageValue<number>(page, 'addCount')).toBe(0)
  })

  test('a covered button is not clicked, and the hint names the cover', async ({ page }) => {
    await openFixture(page, 'covered')
    const cover = await refNamed(page, 'Get 50% off on your first order')
    const outcome = await act(page, { type: 'click', selector: '#target' })
    expect(outcome).toMatchObject({ status: 'not_run', reason: 'covered', ref_hint: cover })
    expect(await pageValue<number>(page, 'bagged')).toBe(0)
    expect(await act(page, { type: 'click', selector: '#off' })).toMatchObject({ status: 'not_run', reason: 'disabled' })
  })

  test('an element that stays beside the viewport gets its events with the detail offscreen_target', async ({ page }) => {
    await openFixture(page, 'offscreen-drawer')
    const outcome = await act(page, { type: 'click', selector: '#minus' })
    expect(outcome).toMatchObject({ status: 'ok', detail: 'offscreen_target' })
    expect(await page.textContent('#qty')).toBe('1')
    expect(await act(page, { type: 'input_text', selector: '#note', text: 'Ring twice' })).toMatchObject({ status: 'ok', detail: 'offscreen_target' })
    expect(await page.inputValue('#note')).toBe('Ring twice')
    expect(await act(page, { type: 'select_option', selector: '#tip', option_text: '₹20' })).toMatchObject({ status: 'ok', detail: 'offscreen_target' })
    expect(await act(page, { type: 'press_key', key: 'Escape', selector: '#note' })).toMatchObject({ status: 'ok', detail: 'offscreen_target' })
  })

  test('hover runs the hover events on the target', async ({ page }) => {
    await openFixture(page, 'actions')
    expect((await act(page, { type: 'hover', selector: '#tip' })).status).toBe('ok')
    expect(await pageValue<number>(page, 'hovered')).toBe(1)
  })

  test('locate gives the box of the target, or the reason', async ({ page }) => {
    await openFixture(page, 'actions')
    const box = await locatePage(page, { action: { type: 'click', selector: '#add' }, ref_base: REF_BASE })
    expect(box).toMatchObject({ rect: { width: expect.any(Number), height: expect.any(Number) } })
    expect(await locatePage(page, { action: { type: 'click', ref: 12 }, ref_base: REF_BASE })).toEqual({ reason: 'ref_unknown' })
    expect(await locatePage(page, { action: { type: 'click', x: 5000, y: 1 }, ref_base: REF_BASE })).toEqual({ reason: 'point_outside' })
  })
})

test.describe('typing, options and keys', () => {
  test('input_text sets a React 18 controlled input, and a value that the page puts back is reported', async ({ page }) => {
    await openFixture(page, 'react-input')
    await page.waitForSelector('#locked')
    expect((await act(page, { type: 'input_text', selector: '#pincode', text: '560034' })).status).toBe('ok')
    expect(await page.textContent('#mirror')).toBe('560034')
    const reverted = await act(page, { type: 'input_text', selector: '#locked', text: 'Thanks' })
    expect(reverted).toMatchObject({ status: 'no_effect', reason: 'no_change', detail: 'value_reverted' })
    expect(await page.inputValue('#locked')).toBe('Happy birthday')
  })

  test('input_text types into a delivery PIN code field', async ({ page }) => {
    await openFixture(page, 'actions')
    expect((await act(page, { type: 'input_text', selector: '#pin', text: '560034' })).status).toBe('ok')
    expect(await page.inputValue('#pin')).toBe('560034')
  })

  test('input_text into a search field is refused before the page scrolls', async ({ page }) => {
    await openFixture(page, 'actions')
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const start = await scrollPosition(page)
    expect(await act(page, { type: 'input_text', selector: '#find', text: 'whey' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('#find')).toBe('')
    expect(await scrollPosition(page)).toEqual(start)
  })

  test('input_text into a password field is refused', async ({ page }) => {
    await openFixture(page, 'login-otp')
    expect(await act(page, { type: 'input_text', selector: '[name=pwd]', text: 'guess' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('[name=pwd]')).toBe('hunter2')
  })

  test('select_option picks the option by its text and fires change', async ({ page }) => {
    await openFixture(page, 'actions')
    expect((await act(page, { type: 'select_option', selector: '#pack', option_text: '2 lb' })).status).toBe('ok')
    expect(await page.inputValue('#pack')).toBe('2 lb')
    expect(await pageValue<string[]>(page, 'changes')).toEqual(['2 lb'])
    expect(await act(page, { type: 'select_option', selector: '#pack', option_text: '10 lb' })).toMatchObject({ status: 'not_run', reason: 'option_missing' })
  })

  test('select_option into a select of a secret class is refused', async ({ page }) => {
    await openFixture(page, 'expiry-select')
    expect(await act(page, { type: 'select_option', selector: '[name=exp-month]', option_text: '12' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('[name=exp-month]')).toBe('07')
    expect((await act(page, { type: 'select_option', selector: '[name=slot]', option_text: 'Morning' })).status).toBe('ok')
    expect(await page.inputValue('[name=slot]')).toBe('a')
  })

  test('a key that changes the value of a secret select is refused', async ({ page }) => {
    await openFixture(page, 'expiry-select')
    expect(await act(page, { type: 'press_key', key: 'ArrowDown', selector: '[name=exp-month]' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('[name=exp-month]')).toBe('07')
    expect((await act(page, { type: 'press_key', key: 'ArrowUp', selector: '[name=slot]' })).status).toBe('ok')
    expect(await page.inputValue('[name=slot]')).toBe('a')
  })

  test('Backspace in a password field is refused, and Enter there still submits', async ({ page }) => {
    await openFixture(page, 'login-otp')
    await page.evaluate(() => {
      Reflect.set(window, 'submits', 0)
      document.getElementById('login')?.addEventListener('submit', (event) => {
        event.preventDefault()
        Reflect.set(window, 'submits', Number(Reflect.get(window, 'submits')) + 1)
      })
    })
    expect(await act(page, { type: 'press_key', key: 'Backspace', selector: '[name=pwd]' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    await page.focus('[name=pwd]')
    expect(await act(page, { type: 'press_key', key: 'Delete' })).toMatchObject({ status: 'not_run', reason: 'field_not_allowed' })
    expect(await page.inputValue('[name=pwd]')).toBe('hunter2')
    expect((await act(page, { type: 'press_key', key: 'Enter', selector: '[name=pwd]' })).status).toBe('ok')
    expect(await pageValue<number>(page, 'submits')).toBe(1)
  })

  test('Space presses a button, and Backspace deletes the character before the caret', async ({ page }) => {
    await openFixture(page, 'actions')
    await page.evaluate(() => document.getElementById('plain')?.addEventListener('click', () => Reflect.set(window, 'compared', true)))
    expect((await act(page, { type: 'press_key', key: 'Space', selector: '#plain' })).status).toBe('ok')
    expect(await pageValue<boolean>(page, 'compared')).toBe(true)
    expect((await act(page, { type: 'input_text', selector: '#name', text: 'Asha' })).status).toBe('ok')
    expect((await act(page, { type: 'press_key', key: 'Backspace', selector: '#name' })).status).toBe('ok')
    expect(await page.inputValue('#name')).toBe('Ash')
  })

  test('Enter in a form field submits the form once, and Tab moves the focus to the next field', async ({ page }) => {
    await openFixture(page, 'actions')
    expect((await act(page, { type: 'press_key', key: 'Enter', selector: '#name' })).status).toBe('ok')
    expect(await pageValue<number>(page, 'submits')).toBe(1)
    expect((await act(page, { type: 'press_key', key: 'Tab' })).status).toBe('ok')
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('pin')
  })
})

test.describe('scroll and wait', () => {
  test('scroll moves the page by 90 % of the viewport for each screen', async ({ page }) => {
    await openFixture(page, 'actions')
    const height = await page.evaluate(() => window.innerHeight)
    expect((await act(page, { type: 'scroll', direction: 'down', screens: 1 })).status).toBe('ok')
    const moved = await page.evaluate(() => window.scrollY)
    expect(Math.abs(moved - 0.9 * height)).toBeLessThanOrEqual(1)
  })

  test('on a locked page with an open sheet, scroll, End and Home move the sheet', async ({ page }) => {
    await openFixture(page, 'sheet')
    const sheetTop = () => page.evaluate(() => document.getElementById('sheet')?.scrollTop ?? -1)
    expect(await act(page, { type: 'scroll', direction: 'down' })).toEqual({ status: 'ok' })
    expect(await sheetTop()).toBeGreaterThan(100)
    expect((await scrollPosition(page)).y).toBe(0)
    expect((await act(page, { type: 'press_key', key: 'End' })).status).toBe('ok')
    expect(await page.evaluate(() => {
      const sheet = document.getElementById('sheet')
      return sheet !== null && sheet.scrollTop + sheet.clientHeight >= sheet.scrollHeight - 1
    })).toBe(true)
    expect((await act(page, { type: 'press_key', key: 'Home' })).status).toBe('ok')
    expect(await sheetTop()).toBe(0)
    expect((await scrollPosition(page)).y).toBe(0)
  })

  test('scroll_to_text brings the first match into view, and a missing text is reported', async ({ page }) => {
    await openFixture(page, 'actions')
    expect(await inViewport(page, 'section:last-of-type h2')).toBe(false)
    expect((await act(page, { type: 'scroll_to_text', text: 'Reviews' })).status).toBe('ok')
    expect(await inViewport(page, 'section:last-of-type h2')).toBe(true)
    expect(await act(page, { type: 'scroll_to_text', text: 'Never on this page' })).toMatchObject({ status: 'not_run', reason: 'text_not_found' })
  })

  test('wait_for dom_stable waits out a mutation burst, and a text that never shows times out', async ({ page }) => {
    await openFixture(page, 'actions')
    const { outcome, ms } = await page.evaluate(async () => {
      const runtime = globalThis.__ky
      if (runtime === undefined) throw new Error('the runtime is not loaded')
      const startBurst = Reflect.get(window, 'startBurst') as () => void
      startBurst()
      const start = performance.now()
      const result = await runtime.act({ index: 0, action: { type: 'wait_for', dom_stable: true, timeout_ms: 2000 }, ref_base: 30_000_000, payment_hosts: [] })
      return { outcome: result, ms: performance.now() - start }
    })
    expect(ActOutcome.parse(outcome).status).toBe('ok')
    expect(ms).toBeGreaterThanOrEqual(1000)
    expect(ms).toBeLessThan(2000)
    expect(await act(page, { type: 'wait_for', text_visible: 'Never', timeout_ms: 300 })).toMatchObject({ status: 'timeout', reason: 'wait_expired' })
  })

  test('wait_for checks the URL and the end of a ref', async ({ page }) => {
    await openFixture(page, 'actions')
    expect(await act(page, { type: 'wait_for', ref_gone: 12, timeout_ms: 300 })).toMatchObject({ status: 'not_run', reason: 'ref_unknown' })
    expect(await act(page, { type: 'wait_for', ref_gone: 40_000_001, timeout_ms: 300 })).toMatchObject({ status: 'not_run', reason: 'ref_unknown' })
    expect((await act(page, { type: 'wait_for', url_contains: 'actions.html', timeout_ms: 300 })).status).toBe('ok')
    const ref = await refNamed(page, 'Compare')
    expect(await act(page, { type: 'wait_for', ref_gone: ref, timeout_ms: 300 })).toMatchObject({ status: 'timeout', reason: 'wait_expired' })
    await page.evaluate(() => setTimeout(() => document.getElementById('plain')?.remove(), 150))
    expect((await act(page, { type: 'wait_for', ref_gone: ref, timeout_ms: 1000 })).status).toBe('ok')
  })
})

test.describe('reads', () => {
  test('get_text cuts lines at 300 units and the read at 6,000 units, and counts the cut units', async ({ page }) => {
    await openFixture(page, 'actions')
    const outcome = await act(page, { type: 'get_text' })
    const lines = readLines(outcome)
    expect(outcome.read?.kind).toBe('text')
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(300)
    expect(units(lines)).toBeLessThanOrEqual(6000)
    expect(units(lines)).toBeGreaterThan(5000)
    expect(outcome.read?.truncated).toBeGreaterThan(0)
    expect(lines).toContain('Optimum Nutrition Gold Standard Whey 2 lb')
    const small = await act(page, { type: 'get_text', selector: '#long', max_chars: 500 })
    expect(units(readLines(small))).toBe(500)
    expect(readLines(small).length).toBeGreaterThanOrEqual(2)
    expect(small.read?.truncated).toBeGreaterThan(200)
  })

  test('find_elements lists roles, names and refs, and a listed ref works', async ({ page }) => {
    await openFixture(page, 'actions')
    const buttons = readLines(await act(page, { type: 'find_elements', selector: 'button' }))
    expect(buttons).toEqual([expect.stringMatching(/^button "Compare" ref=\d+$/)])
    const add = readLines(await act(page, { type: 'find_elements', selector: '.add', match: 'add' }))
    expect(add).toHaveLength(1)
    const ref = Number(/ ref=(\d+)$/.exec(add[0] ?? '')?.[1])
    expect(ref).toBeGreaterThan(REF_BASE)
    expect(add[0]).toMatch(/^generic "ADD" ref=\d+$/)
    expect((await act(page, { type: 'click', ref })).status).toBe('ok')
    expect(await pageValue<number>(page, 'addCount')).toBe(1)
  })

  test('find_elements lists an element without a ref when the document has used every number', async ({ page }) => {
    await loadTestBundle(page, 'entries/near-full.ts')
    await gotoFixture(page, 'product')
    const call: ActCall = { index: 0, action: { type: 'find_elements', selector: 'button' }, ref_base: REF_BASE, payment_hosts: [] }
    const outcome = ActOutcome.parse(await page.evaluate((input) => globalThis.__kyNearFull?.act(input), call))
    expect(readLines(outcome)).toEqual([
      `button "Search" ref=${REF_BASE + 9_999_998}`,
      `button "Tucked under the header" ref=${REF_BASE + 9_999_999}`,
      'button "Size ‹1 kg"',
      'button "Read more highlights"',
      'button "View cart"',
    ])
  })

  test('get_page_info gives the five page lines', async ({ page }) => {
    await openFixture(page, 'actions')
    const lines = readLines(await act(page, { type: 'get_page_info' }))
    expect(lines).toHaveLength(5)
    expect(lines[0]).toBe(`url=${FIXTURE_ORIGIN}/actions.html`)
    expect(lines[1]).toBe('title=Optimum Nutrition Gold Standard Whey 2 lb | Shop')
    expect(lines[2]).toBe('viewport=390x664')
    expect(lines[3]).toMatch(/^page=390x\d+$/)
    expect(lines[4]).toBe('scroll=0,0')
  })

  test('scroll_and_collect reads each screen once and stops at the page end', async ({ page }) => {
    await openFixture(page, 'product')
    const outcome = await act(page, { type: 'scroll_and_collect', direction: 'down', max_scrolls: 20 })
    const lines = readLines(outcome)
    expect(outcome.read?.kind).toBe('collect')
    expect(lines).toContain('Tata Sampann Unpolished Toor Dal 1 kg')
    expect(lines).toContain('Sold by a partner store near you.')
    expect(lines.filter((line) => line === 'Reviews')).toHaveLength(1)
    expect(await page.evaluate(() => Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight)).toBe(true)
  })

  test('no read line holds a value of a secret field', async ({ page }) => {
    await openFixture(page, 'login-otp')
    const reads = [
      await act(page, { type: 'find_elements', selector: 'input' }),
      await act(page, { type: 'get_readable' }),
      await act(page, { type: 'extract', query: 'code' }),
      await act(page, { type: 'get_text' }),
    ]
    const [inputs, , extract] = reads.map(readLines)
    expect(inputs).toContainEqual(expect.stringMatching(/^textbox "Digit 1" ref=\d+$/))
    expect(extract?.some((line) => line.includes('Enter the 4-digit code we sent'))).toBe(true)
    const lines = reads.flatMap(readLines)
    for (const secret of ['1234', 'hunter2', '998877']) {
      for (const line of lines) expect(line).not.toContain(secret)
    }
  })

  test('no read and no match shows the text of a secret editable element or a text area', async ({ page }) => {
    await openFixture(page, 'secret-editable')
    const secrets = ['4821', '5590', '7731']
    const reads = [
      await act(page, { type: 'get_text', selector: '#otp' }),
      await act(page, { type: 'get_text', selector: '#code-digits' }),
      await act(page, { type: 'get_text', selector: '#note' }),
      await act(page, { type: 'get_text' }),
      await act(page, { type: 'find_elements', selector: '#otp, #code-box, #note, #gift' }),
      await act(page, { type: 'find_elements', selector: 'div', match: '4821' }),
      await act(page, { type: 'find_elements', selector: 'div, span', match: '5590' }),
      await act(page, { type: 'extract', query: '4821' }),
    ]
    for (const outcome of reads) {
      for (const line of readLines(outcome)) for (const secret of secrets) expect(line).not.toContain(secret)
    }
    expect(readLines(reads[0] as ActOutcome)).toEqual([])
    expect(readLines(reads[4] as ActOutcome)).toContainEqual(expect.stringMatching(/^textbox "Enter OTP" ref=\d+$/))
    expect(readLines(reads[4] as ActOutcome)).toContainEqual(expect.stringMatching(/ "Gift message" ref=\d+$/))
    expect(readLines(reads[5] as ActOutcome)).toEqual([])
    expect(readLines(reads[6] as ActOutcome)).toEqual([])
    expect(await act(page, { type: 'click', selector: 'div', match: '4821' })).toMatchObject({ status: 'not_run', reason: 'selector_none' })
    expect(readLines(await act(page, { type: 'get_text', selector: '#gift' }))).toEqual(['Happy birthday'])
  })

  test('get_readable keeps the header of an article and leaves out the page landmarks', async ({ page }) => {
    await openFixture(page, 'readable')
    const lines = readLines(await act(page, { type: 'get_readable' }))
    expect(lines).toEqual(['Whey protein 2 lb', 'By Optimum Nutrition', '24 g of protein in each scoop.'])
  })

  test('no read line holds the option list of a secret select', async ({ page }) => {
    await openFixture(page, 'expiry-select')
    const labels = readLines(await act(page, { type: 'find_elements', selector: 'label' }))
    expect(labels).toEqual([expect.stringMatching(/^generic "Expiry" ref=\d+$/), expect.stringMatching(/^generic "Delivery slot" ref=\d+$/)])
    const lines = [...labels, ...readLines(await act(page, { type: 'get_text' })), ...readLines(await act(page, { type: 'extract', query: 'expiry' }))]
    for (const option of ['Month', '07', '2029']) {
      for (const line of lines) expect(line).not.toContain(option)
    }
  })

  test('reads and the state before an action make no change to the page DOM', async ({ page }) => {
    await openFixture(page, 'product')
    const { outcomes, during } = await page.evaluate(async (input) => {
      const runtime = globalThis.__ky
      if (runtime === undefined) throw new Error('the runtime is not loaded')
      let count = 0
      const observer = new MutationObserver((records) => {
        count += records.length
      })
      observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
      const results = []
      for (const action of input.actions) results.push(await runtime.act({ index: 0, action, ref_base: input.ref_base, payment_hosts: [] }))
      await new Promise((resolve) => setTimeout(resolve, 50))
      const total = count + observer.takeRecords().length
      observer.disconnect()
      return { outcomes: results, during: total }
    }, {
      ref_base: REF_BASE,
      actions: [
        { type: 'get_text' },
        { type: 'get_readable' },
        { type: 'find_elements', selector: 'button, .add, h2' },
        { type: 'get_page_info' },
        { type: 'extract', query: 'delivery' },
        { type: 'scroll_to_text', text: 'Reviews' },
        { type: 'wait_for', dom_stable: true, timeout_ms: 500 },
        { type: 'hover', selector: 'h1' },
        { type: 'press_key', key: 'Escape' },
      ] satisfies Action[],
    })
    for (const outcome of outcomes) expect(ActOutcome.parse(outcome).status).toBe('ok')
    expect(during).toBe(0)
  })
})

test.describe('the state before an action', () => {
  test('only an action that can change the page carries before', async ({ page }) => {
    await openFixture(page, 'actions')
    const before = { href: `${FIXTURE_ORIGIN}/actions.html`, stage: 'product' }
    const changing: Action[] = [
      { type: 'hover', selector: '#tip' },
      { type: 'input_text', selector: '#name', text: 'Asha' },
      { type: 'select_option', selector: '#pack', option_text: '5 lb' },
      { type: 'press_key', key: 'Escape' },
      { type: 'click', selector: '#plain' },
    ]
    for (const action of changing) expect((await act(page, action)).before, action.type).toEqual(before)
    // A page action that does not run still carries the state before it.
    expect(await act(page, { type: 'click', ref: 12 })).toEqual({ status: 'not_run', reason: 'ref_unknown', before })
    const others: Action[] = [
      { type: 'get_text' },
      { type: 'get_readable' },
      { type: 'find_elements', selector: 'button' },
      { type: 'get_page_info' },
      { type: 'extract', query: 'protein' },
      { type: 'scroll', direction: 'down' },
      { type: 'scroll', selector: '#end' },
      { type: 'scroll_to_text', text: 'Reviews' },
      { type: 'scroll_and_collect', direction: 'up', max_scrolls: 1 },
      { type: 'wait_for', url_contains: 'actions', timeout_ms: 100 },
    ]
    for (const action of others) {
      const outcome = await act(page, action)
      expect(outcome.status, action.type).toBe('ok')
      expect(outcome, action.type).not.toHaveProperty('before')
    }
  })
})

test.describe('actions outside phase B', () => {
  test('execute_js, get_cookies and new_tab are not sent', async ({ page }) => {
    await openFixture(page, 'actions')
    const actions: Action[] = [
      { type: 'execute_js', script: 'document.title' },
      { type: 'get_cookies' },
      { type: 'new_tab', url: 'https://shop.kyaloon.test/' },
    ]
    for (const action of actions) {
      expect(await act(page, action), action.type).toEqual({ status: 'not_run', reason: 'not_sent', detail: 'phase_unavailable' })
    }
  })
})
