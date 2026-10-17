import { expect, test, type Page } from '@playwright/test'
import { ChoreCall, ChoreFactsReply } from '../../src/agent/runtime/bridge'
import { CHORE_FACTS, type ChoreFacts } from '../../src/agent/runtime/chore-facts'
import { contentItems, elements, observe, open, stubFrames } from './support'

const QUIET: ChoreFacts = { login_wall: false, otp_prompt: false, challenge: false, location_prompt: false, login_stage: false, payment_stage: false }

async function chore(page: Page, paymentHosts: string[] = []): Promise<ChoreFacts> {
  const call = ChoreCall.parse({ payment_hosts: paymentHosts })
  const raw: unknown = await page.evaluate((input) => globalThis.__ky.chore(input), call)
  expect(Object.keys(raw ?? {}).sort()).toEqual([...CHORE_FACTS].sort())
  expect(Object.values(raw ?? {}).every((value) => typeof value === 'boolean')).toBe(true)
  return ChoreFactsReply.parse(raw)
}

test.describe('login-otp.html', () => {
  test('the login form gives login_wall, otp_prompt and login_stage, and the reply holds no page text', async ({ page }) => {
    await open(page, 'login-otp.html')
    const facts = await chore(page)
    expect(facts).toEqual({ ...QUIET, login_wall: true, otp_prompt: true, login_stage: true })
    const text = JSON.stringify(facts)
    for (const pageText of ['9876543210', 'hunter2', 'Log in', 'OTP', 'Verify']) expect(text).not.toContain(pageText)
  })

  test('the facts clear when the login forms go', async ({ page }) => {
    await open(page, 'login-otp.html')
    await page.evaluate(() => document.querySelectorAll('form').forEach((form) => form.remove()))
    expect(await chore(page)).toEqual(QUIET)
  })
})

test.describe('pincode-box.html', () => {
  test('the page shows no location dialog, so location_prompt is false, and its UPI PIN box gives payment_stage', async ({ page }) => {
    await open(page, 'pincode-box.html')
    expect(await chore(page)).toEqual({ ...QUIET, payment_stage: true })
  })

  test('a delivery location dialog on the page gives location_prompt', async ({ page }) => {
    await open(page, 'pincode-box.html')
    await page.evaluate(() => {
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      dialog.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:45%;z-index:20;background:#fff'
      dialog.innerHTML = '<h2>Select your delivery location</h2><button type="button">Detect my location</button>'
      document.body.append(dialog)
    })
    expect((await chore(page)).location_prompt).toBe(true)
  })
})

test.describe('payment-frame.html', () => {
  test('payment_stage is true when the call names the payment host of the frame, and false when it does not', async ({ page }) => {
    await stubFrames(page)
    await open(page, 'payment-frame.html')
    expect(await chore(page, ['razorpay.com'])).toEqual({ ...QUIET, payment_stage: true })
    expect(await chore(page)).toEqual(QUIET)
  })
})

test.describe('product.html', () => {
  test('a chore read between two observes changes no ref and does not see a new element first', async ({ page }) => {
    await open(page, 'product.html')
    const first = await observe(page)
    await page.evaluate(() => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = 'Notify me'
      document.querySelector('.price')?.before(button)
    })
    expect(await chore(page)).toEqual(QUIET)
    const second = await observe(page)
    expect(elements(contentItems(second)).filter((item) => item.fresh).map((item) => item.name)).toEqual(['Notify me'])
    const kept = elements(contentItems(second)).filter((item) => !item.fresh)
    expect(kept.map((item) => item.ref)).toEqual(elements(contentItems(first)).map((item) => item.ref))
  })
})
