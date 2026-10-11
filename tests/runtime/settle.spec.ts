import { expect, test, type Page } from '@playwright/test'
import type { Expect } from '../../src/agent/agent-contracts'
import { ActBefore, SettleCall, SettleOutcome, Signals } from '../../src/agent/runtime/bridge'
import { observe, refNamed, RUNTIME } from './support'

const ORIGIN = 'https://shop.test'

async function open(page: Page): Promise<void> {
  await page.addInitScript({ path: RUNTIME })
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ path: `${test.info().config.rootDir}/pages/settle.html` }))
  await page.goto(`${ORIGIN}/product/1`)
}

async function takeBefore(page: Page): Promise<ActBefore> {
  const parts = await observe(page)
  return ActBefore.parse({ href: await page.evaluate(() => location.href), cart_count: parts.signals.cart_count, stage: parts.stage })
}

function settleCall(expectation: Expect | undefined, before: ActBefore | undefined): SettleCall {
  return SettleCall.parse({ action: { type: 'click', selector: '.add', expect: expectation }, before, poll_ms: 100, quiet_ms: 300, cap_ms: 2000 })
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
    const call = settleCall({ kind: 'value_equals', ref: refNamed(await observe(page), 'Quantity'), value: '2' }, await takeBefore(page))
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
    const call = settleCall({ kind: 'value_equals', ref: refNamed(await observe(page), 'Pack'), value: '2 packs' }, await takeBefore(page))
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
    const outcome = await settle(page, settleCall({ kind: 'value_equals', ref: refNamed(await observe(page), 'Password'), value: 'hunter2' }, await takeBefore(page)))
    expect(outcome.result).toBe('expect_failed')
  })

  test('value_equals on a one-time-code field or a CVV field is expect_failed, also when the value is equal', async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      for (const [label, autocomplete, value] of [
        ['Enter OTP', 'one-time-code', '482916'],
        ['CVV', 'cc-csc', '123'],
      ]) {
        const input = document.createElement('input')
        input.setAttribute('aria-label', label)
        input.setAttribute('autocomplete', autocomplete)
        input.value = value
        input.style.display = 'block'
        document.querySelector('h1')?.after(input)
      }
    })
    const parts = await observe(page)
    const results: string[] = []
    for (const [name, value] of [
      ['Enter OTP', '482916'],
      ['CVV', '123'],
    ]) {
      results.push((await settle(page, settleCall({ kind: 'value_equals', ref: refNamed(parts, name), value }, await takeBefore(page)))).result)
    }
    expect(results).toEqual(['expect_failed', 'expect_failed'])
  })

  test('value_equals on a one-time-code field that only its label and placeholder name is expect_failed, and the code shows nowhere', async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'tel'
      input.inputMode = 'numeric'
      input.setAttribute('aria-label', 'Mobile number verification')
      input.placeholder = 'Enter OTP'
      input.value = '482916'
      input.style.display = 'block'
      document.querySelector('h1')?.after(input)
    })
    const parts = await observe(page)
    expect(JSON.stringify(parts)).not.toContain('482916')
    const outcome = await settle(page, settleCall({ kind: 'value_equals', ref: refNamed(parts, 'Mobile number verification'), value: '482916' }, await takeBefore(page)))
    expect(outcome.result).toBe('expect_failed')
  })

  test('gone is ok after the page removes the toast', async ({ page }) => {
    await open(page)
    const call = settleCall({ kind: 'gone', ref: refNamed(await observe(page), 'Free delivery unlocked') }, await takeBefore(page))
    const reply = await page.evaluate((call) => {
      setTimeout(() => document.querySelector('.toast')?.remove(), 300)
      return globalThis.__ky.settle(call)
    }, call)
    expectOkAfterTheChange(SettleOutcome.parse(reply))
  })

  test('gone is ok after the page hides the toast', async ({ page }) => {
    await open(page)
    const call = settleCall({ kind: 'gone', ref: refNamed(await observe(page), 'Free delivery unlocked') }, await takeBefore(page))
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

  test('cart_count_delta 1 is ok soon after the page raises the cart count at 500 ms', async ({ page }) => {
    await open(page)
    const before = await takeBefore(page)
    expect(before.cart_count).toBe(1)
    const reply = await page.evaluate((call) => {
      setTimeout(() => {
        const cart = document.querySelector('.cart')
        if (cart) cart.textContent = 'My Cart 2'
      }, 500)
      return globalThis.__ky.settle(call)
    }, settleCall({ kind: 'cart_count_delta', delta: 1 }, before))
    const outcome = SettleOutcome.parse(reply)
    expect(outcome.result).toBe('ok')
    expect(outcome.ms).toBeGreaterThanOrEqual(450)
    expect(outcome.ms).toBeLessThan(1000)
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

  test('a page that becomes a challenge page during settle gives challenge and the stage challenge', async ({ page }) => {
    await open(page)
    const reply = await page.evaluate((call) => {
      setTimeout(() => (document.title = 'Just a moment...'), 300)
      return globalThis.__ky.settle(call)
    }, settleCall(undefined, await takeBefore(page)))
    const outcome = SettleOutcome.parse(reply)
    expect(outcome).toMatchObject({ result: 'challenge', stage: 'challenge' })
    expect(outcome.ms).toBeLessThan(900)
  })

  test('a challenge wins over an expectation that holds at the same time', async ({ page }) => {
    await open(page)
    const reply = await page.evaluate((call) => {
      setTimeout(() => {
        document.title = 'Just a moment...'
        history.pushState({}, '', '/cdn-cgi/challenge-platform')
      }, 300)
      return globalThis.__ky.settle(call)
    }, settleCall({ kind: 'url_changes' }, await takeBefore(page)))
    expect(SettleOutcome.parse(reply)).toMatchObject({ result: 'challenge', stage: 'challenge' })
  })

  test('the stage at the end is cart after the page opens its cart drawer, while before.stage was product', async ({ page }) => {
    await open(page)
    const before = await takeBefore(page)
    expect(before.stage).toBe('product')
    const reply = await page.evaluate((call) => {
      setTimeout(() => {
        const drawer = document.createElement('aside')
        drawer.setAttribute('role', 'dialog')
        drawer.setAttribute('aria-label', 'My Cart')
        drawer.style.cssText = 'position:fixed;top:0;right:0;bottom:0;width:88%;z-index:30;padding:16px;background:#fff'
        drawer.innerHTML = '<h2>My Cart</h2><div><span>Fast&amp;Up Reload, 20 tablets</span> <span>&#8377;194</span> <button type="button" aria-label="Remove one">&minus;</button> <span>1</span> <button type="button" aria-label="Add one">+</button></div>'
        document.body.append(drawer)
      }, 300)
      return globalThis.__ky.settle(call)
    }, settleCall(undefined, before))
    expect(SettleOutcome.parse(reply)).toMatchObject({ result: 'ok', stage: 'cart' })
  })
})

test.describe('signals', () => {
  test('__ky.signals gives the signals of the page, and challenge once the page becomes a challenge page', async ({ page }) => {
    await open(page)
    const signals = async (): Promise<Signals> => Signals.parse(await page.evaluate(() => globalThis.__ky.signals()))
    expect(await signals()).toEqual({ cart_count: 1, price_inr: 194, out_of_stock: false })
    await page.evaluate(() => (document.title = 'Just a moment...'))
    expect(await signals()).toEqual({ cart_count: 1, price_inr: 194, out_of_stock: false, challenge: true })
  })
})
