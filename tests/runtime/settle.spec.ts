import { expect, test, type Page } from '@playwright/test'
import type { Expect } from '../../src/agent/agent-contracts'
import { ActBefore, ObserveParts, SettleCall, SettleOutcome } from '../../src/agent/runtime/bridge'

const ORIGIN = 'https://shop.test'
const REF_BASE = 300000

async function open(page: Page): Promise<void> {
  await page.addInitScript({ path: 'src/agent/runtime/.build/runtime.js' })
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ path: `${test.info().config.rootDir}/pages/settle.html` }))
  await page.goto(`${ORIGIN}/product/1`)
}

async function observe(page: Page): Promise<ObserveParts> {
  return ObserveParts.parse(await page.evaluate((call) => globalThis.__ky.observe(call), { ref_base: REF_BASE, payment_hosts: [] as string[] }))
}

async function refNamed(page: Page, name: string): Promise<number> {
  const parts = await observe(page)
  const items = 'items' in parts.content ? parts.content.items : []
  for (const item of items) if (item.kind === 'element' && item.name === name) return item.ref
  throw new Error(`observe shows no element named ${name}`)
}

async function takeBefore(page: Page): Promise<ActBefore> {
  const parts = await observe(page)
  return ActBefore.parse({ href: await page.evaluate(() => location.href), cart_count: parts.signals.cart_count, stage: parts.stage })
}

function settleCall(expect: Expect | undefined, before: ActBefore | undefined): SettleCall {
  return SettleCall.parse({ action: { type: 'click', selector: '.add', expect }, before, poll_ms: 100, quiet_ms: 300, cap_ms: 2000 })
}

async function settle(page: Page, call: SettleCall): Promise<SettleOutcome> {
  return SettleOutcome.parse(await page.evaluate((call) => globalThis.__ky.settle(call), call))
}

function expectOkAfterTheChange(outcome: SettleOutcome): void {
  expect(outcome.result).toBe('ok')
  expect(outcome.ms).toBeGreaterThanOrEqual(250)
  expect(outcome.ms).toBeLessThan(1000)
}

test.describe('settle.html', () => {
  test('url_changes is ok after the page pushes a new URL', async ({ page }) => {
    await open(page)
    const call = settleCall({ kind: 'url_changes' }, await takeBefore(page))
    const reply = await page.evaluate((call) => {
      setTimeout(() => history.pushState({}, '', '?unit=2'), 300)
      return globalThis.__ky.settle(call)
    }, call)
    expectOkAfterTheChange(SettleOutcome.parse(reply))
  })

  test('url_changes with no before is ok at once', async ({ page }) => {
    await open(page)
    const outcome = await settle(page, settleCall({ kind: 'url_changes' }, undefined))
    expect(outcome.result).toBe('ok')
    expect(outcome.ms).toBeLessThan(100)
  })

  test('url_contains cart is ok after the page pushes /cart', async ({ page }) => {
    await open(page)
    const call = settleCall({ kind: 'url_contains', value: 'cart' }, await takeBefore(page))
    const reply = await page.evaluate((call) => {
      setTimeout(() => history.pushState({}, '', '/cart'), 300)
      return globalThis.__ky.settle(call)
    }, call)
    expectOkAfterTheChange(SettleOutcome.parse(reply))
  })

  test('value_equals is ok after the page sets the input value to 2', async ({ page }) => {
    await open(page)
    const call = settleCall({ kind: 'value_equals', ref: await refNamed(page, 'Quantity'), value: '2' }, await takeBefore(page))
    const reply = await page.evaluate((call) => {
      setTimeout(() => {
        const input = document.querySelector<HTMLInputElement>('#quantity')
        if (input) input.value = '2'
      }, 300)
      return globalThis.__ky.settle(call)
    }, call)
    expectOkAfterTheChange(SettleOutcome.parse(reply))
  })

  test('value_equals on a select compares the text of the selected option', async ({ page }) => {
    await open(page)
    const call = settleCall({ kind: 'value_equals', ref: await refNamed(page, 'Pack'), value: '2 packs' }, await takeBefore(page))
    const reply = await page.evaluate((call) => {
      setTimeout(() => {
        const select = document.querySelector<HTMLSelectElement>('#pack')
        if (select) select.value = 'sku-2'
      }, 300)
      return globalThis.__ky.settle(call)
    }, call)
    expectOkAfterTheChange(SettleOutcome.parse(reply))
  })

  test('value_equals on a password field is expect_failed, also when the value is equal', async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      const password = document.createElement('input')
      password.type = 'password'
      password.setAttribute('aria-label', 'Password')
      password.value = 'hunter2'
      document.querySelector('.options')?.append(password)
    })
    const outcome = await settle(page, settleCall({ kind: 'value_equals', ref: await refNamed(page, 'Password'), value: 'hunter2' }, await takeBefore(page)))
    expect(outcome.result).toBe('expect_failed')
  })

  test('gone is ok after the page removes the toast', async ({ page }) => {
    await open(page)
    const call = settleCall({ kind: 'gone', ref: await refNamed(page, 'Free delivery unlocked') }, await takeBefore(page))
    const reply = await page.evaluate((call) => {
      setTimeout(() => document.querySelector('.toast')?.remove(), 300)
      return globalThis.__ky.settle(call)
    }, call)
    expectOkAfterTheChange(SettleOutcome.parse(reply))
  })

  test('gone is ok after the page hides the toast', async ({ page }) => {
    await open(page)
    const call = settleCall({ kind: 'gone', ref: await refNamed(page, 'Free delivery unlocked') }, await takeBefore(page))
    const reply = await page.evaluate((call) => {
      setTimeout(() => document.querySelector<HTMLElement>('.toast')?.style.setProperty('display', 'none'), 300)
      return globalThis.__ky.settle(call)
    }, call)
    expectOkAfterTheChange(SettleOutcome.parse(reply))
  })

  test('appears Added is ok after the page adds that text in capitals', async ({ page }) => {
    await open(page)
    const call = settleCall({ kind: 'appears', text: 'Added' }, await takeBefore(page))
    const reply = await page.evaluate((call) => {
      setTimeout(() => {
        const note = document.createElement('p')
        note.className = 'note'
        note.textContent = 'Added'
        document.querySelector('main')?.append(note)
      }, 300)
      return globalThis.__ky.settle(call)
    }, call)
    expectOkAfterTheChange(SettleOutcome.parse(reply))
  })

  test('cart_count_delta with no change is expect_failed at the cap', async ({ page }) => {
    await open(page)
    const outcome = await settle(page, settleCall({ kind: 'cart_count_delta', delta: 1 }, await takeBefore(page)))
    expect(outcome.result).toBe('expect_failed')
    expect(outcome.ms).toBeGreaterThanOrEqual(2000)
    expect(outcome.ms).toBeLessThan(2500)
  })

  test('cart_count_delta with no before is expect_failed', async ({ page }) => {
    await open(page)
    const outcome = await settle(page, settleCall({ kind: 'cart_count_delta', delta: 1 }, undefined))
    expect(outcome.result).toBe('expect_failed')
  })

  test('with no expect, a 600 ms mutation burst settles 300 ms after the last mutation', async ({ page }) => {
    await open(page)
    const call = settleCall(undefined, await takeBefore(page))
    const reply = await page.evaluate((call) => {
      const start = performance.now()
      const mutate = (): void => {
        document.querySelector('main')?.append(document.createElement('span'))
        if (performance.now() - start < 600) setTimeout(mutate, 50)
      }
      mutate()
      return globalThis.__ky.settle(call)
    }, call)
    const outcome = SettleOutcome.parse(reply)
    expect(outcome.result).toBe('ok')
    expect(outcome.ms).toBeGreaterThanOrEqual(900)
    expect(outcome.ms).toBeLessThanOrEqual(1500)
  })
})
