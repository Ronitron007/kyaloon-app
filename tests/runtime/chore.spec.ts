import { expect, test, type Page } from '@playwright/test'
import { ChoreCall, ChoreFactsReply } from '../../src/agent/runtime/bridge'
import { CHORE_FACTS, type ChoreFacts } from '../../src/agent/runtime/chore-facts'
import { contentItems, elements, observe, open, stubFrames } from './support'

const QUIET: ChoreFacts = { login_wall: false, otp_prompt: false, challenge: false, location_prompt: false, login_stage: false, payment_stage: false, modal_open: false }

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

test.describe('login-modal.html', () => {
  test('modal_open stays true while the login dialog shows only a spinner, and goes false when the dialog closes', async ({ page }) => {
    await open(page, 'login-modal.html')
    expect(await chore(page)).toMatchObject({ login_wall: true, otp_prompt: false, modal_open: true })
    await page.getByRole('button', { name: 'Continue' }).click()
    expect(await chore(page)).toMatchObject({ login_wall: false, otp_prompt: false, modal_open: true })
    await page.evaluate(() => {
      const login = document.getElementById('login')
      if (login !== null) login.hidden = true
    })
    expect(await chore(page)).toEqual(QUIET)
  })

  test('an open dialog element and an aria-modal element give modal_open, and a hidden one does not', async ({ page }) => {
    await open(page, 'login-modal.html')
    await page.evaluate(() => document.getElementById('login')?.remove())
    expect((await chore(page)).modal_open).toBe(false)
    await page.evaluate(() => {
      const dialog = document.createElement('dialog')
      dialog.id = 'native'
      dialog.innerHTML = '<p>Please wait</p>'
      document.body.append(dialog)
      dialog.showModal()
    })
    expect((await chore(page)).modal_open).toBe(true)
    await page.evaluate(() => document.querySelector<HTMLDialogElement>('#native')?.close())
    expect((await chore(page)).modal_open).toBe(false)
    await page.evaluate(() => {
      const sheet = document.createElement('div')
      sheet.id = 'sheet'
      sheet.setAttribute('aria-modal', 'true')
      sheet.style.cssText = 'position:fixed;inset:20% 0 0 0;background:#fff'
      document.body.append(sheet)
    })
    expect((await chore(page)).modal_open).toBe(true)
    await page.evaluate(() => {
      const sheet = document.getElementById('sheet')
      if (sheet !== null) sheet.style.display = 'none'
    })
    expect((await chore(page)).modal_open).toBe(false)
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
