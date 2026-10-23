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
    expect(await probe(page)).toEqual({ stage: 'login', secret_focused: true })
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
    expect(reply).toEqual({ stage: 'cart', secret_focused: false })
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
    expect(await probe(page)).toEqual({ stage: 'product', secret_focused: false })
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
