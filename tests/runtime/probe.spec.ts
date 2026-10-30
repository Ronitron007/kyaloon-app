import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ProbeCall, ProbeReply } from '../../src/agent/runtime/bridge'
import { open, RUNTIME, stubFrames } from './support'

async function probe(page: Page, paymentHosts: string[] = []): Promise<ProbeReply> {
  const call = ProbeCall.parse({ payment_hosts: paymentHosts })
  return ProbeReply.parse(await page.evaluate((input) => globalThis.__ky.probe(input), call))
}

test.describe('login-otp.html', () => {
  test('the focused OTP box gives stage login and secret_focused', async ({ page }) => {
    await open(page, 'login-otp.html')
    await page.locator('.otp input').first().focus()
    expect(await probe(page)).toEqual({ stage: 'login', secret_focused: true, href: page.url() })
  })

  test('the focused password box gives secret_focused, and a focused phone box does not', async ({ page }) => {
    await open(page, 'login-otp.html')
    await page.locator('#password').focus()
    expect((await probe(page)).secret_focused).toBe(true)
    await page.locator('#phone').focus()
    expect((await probe(page)).secret_focused).toBe(false)
  })
})

test.describe('cart-page.html', () => {
  test('the cart at /cart gives stage cart with no secret focused, and equals the runtime golden probe.cart.json', async ({ page }) => {
    await page.addInitScript({ path: RUNTIME })
    await page.route('https://shop.test/**', (route) => route.fulfill({ path: `${test.info().config.rootDir}/pages/cart-page.html` }))
    await page.goto('https://shop.test/cart')
    const reply = await probe(page)
    expect(reply).toEqual({ stage: 'cart', secret_focused: false, href: 'https://shop.test/cart' })
    const golden: unknown = JSON.parse(readFileSync(join(test.info().config.rootDir, '../../modules/agent-browser/golden/runtime/probe.cart.json'), 'utf8'))
    expect(reply).toEqual(golden)
  })
})

test.describe('payment-frame.html', () => {
  test('a payment frame of a named payment host gives stage payment', async ({ page }) => {
    await stubFrames(page)
    await open(page, 'payment-frame.html')
    expect((await probe(page, ['razorpay.com'])).stage).toBe('payment')
    expect((await probe(page)).stage).not.toBe('payment')
  })
})

test.describe('product.html', () => {
  test('the focused search box is not a secret field', async ({ page }) => {
    await open(page, 'product.html')
    await page.locator('input[type="search"]').focus()
    expect(await probe(page)).toEqual({ stage: 'product', secret_focused: false, href: page.url() })
  })

  test('a focused password box inside an open shadow root gives secret_focused', async ({ page }) => {
    await open(page, 'product.html')
    await page.evaluate(() => {
      const host = document.createElement('div')
      document.body.append(host)
      const root = host.attachShadow({ mode: 'open' })
      root.innerHTML = '<label>Password <input type="password"></label>'
      root.querySelector('input')?.focus()
    })
    expect((await probe(page)).secret_focused).toBe(true)
  })
})

test.describe('the href of the probe', () => {
  test('the probe gives location.href, so a pushState after the probe changes the href that the script wrapper compares', async ({ page }) => {
    await open(page, 'product.html')
    const before = await probe(page)
    expect(before.href).toBe(page.url())
    await page.evaluate(() => history.pushState({}, '', '?step=pay'))
    expect((await probe(page)).href).toBe(`${before.href}?step=pay`)
  })
})

test.describe('a same-origin frame', () => {
  test('a focused OTP box inside a same-origin iframe gives secret_focused, and a focused search box there does not', async ({ page }) => {
    await page.addInitScript({ path: RUNTIME })
    await page.route('https://shop.test/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: route.request().url().endsWith('/otp')
          ? '<!doctype html><label>Enter OTP <input id="otp" inputmode="numeric" maxlength="6"></label><input id="search" type="search">'
          : '<!doctype html><title>Verify</title><h1>Verify your number</h1><iframe src="/otp"></iframe>',
      }),
    )
    await page.goto('https://shop.test/verify')
    const frame = page.frameLocator('iframe')
    await frame.locator('#otp').focus()
    const otp = await probe(page)
    expect([otp.secret_focused, otp.href]).toEqual([true, 'https://shop.test/verify'])
    await frame.locator('#search').focus()
    expect((await probe(page)).secret_focused).toBe(false)
  })
})
