import { expect, test } from '@playwright/test'
import { type ObservationItemPart, type ObserveParts } from '../../src/agent/runtime/bridge'
import { gotoFixture, loadRuntime, loadTestBundle, observePage, openFixture, routeStub } from './helpers'

type ElementItem = Extract<ObservationItemPart, { kind: 'element' }>

const call = { ref_base: 30_000_000, payment_hosts: [] }

function elements(parts: ObserveParts): ElementItem[] {
  const items = [...parts.blocking.flatMap((layer) => layer.items), ...('items' in parts.content ? parts.content.items : [])]
  return items.filter((item): item is ElementItem => item.kind === 'element')
}

function ofClass(parts: ObserveParts, field: string): ElementItem[] {
  return elements(parts).filter((item) => item.attrs.field === field)
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(strings)
  return []
}

function fieldItems(parts: ObserveParts): ElementItem[] {
  return elements(parts).filter((item) => item.attrs.field !== undefined)
}

test.describe('fields and secrets', () => {
  test('a script-filled OTP code, one-time code and password never reach the reply', async ({ page }) => {
    await openFixture(page, 'login-otp')
    const parts = await observePage(page, call)
    const boxes = ofClass(parts, 'otp').filter((item) => item.name.startsWith('Digit'))
    expect(boxes.map((item) => item.attrs.value)).toEqual(['{{secret}}', '{{secret}}', '{{secret}}', '{{secret}}'])
    const code = ofClass(parts, 'otp').find((item) => item.name.startsWith('Verification code'))
    expect(code?.attrs.value).toBe('{{secret}}')
    const password = ofClass(parts, 'password')
    expect(password).toHaveLength(1)
    expect(password[0]?.attrs).not.toHaveProperty('value')
    const text = JSON.stringify(parts)
    for (const secret of ['1234', 'hunter2', '998877']) expect(text).not.toContain(secret)
    expect(text.match(/\{\{secret\}\}/g)).toHaveLength(5)
  })

  test('an empty secret box has an empty value, and a value that the page changes later is masked at once', async ({ page }) => {
    await openFixture(page, 'login-otp')
    await page.evaluate(() => {
      const boxes = document.querySelectorAll<HTMLInputElement>('.otp input')
      const last = boxes[3]
      if (last !== undefined) last.value = ''
    })
    const cleared = ofClass(await observePage(page, call), 'otp').filter((item) => item.name.startsWith('Digit'))
    expect(cleared.map((item) => item.attrs.value)).toEqual(['{{secret}}', '{{secret}}', '{{secret}}', ''])
    await page.evaluate(() => {
      const first = document.querySelector<HTMLInputElement>('.otp input')
      if (first !== null) first.value = '9'
      const password = document.querySelector<HTMLInputElement>('[name=pwd]')
      if (password !== null) password.value = 'second-password'
    })
    const changed = await observePage(page, call)
    expect(JSON.stringify(changed)).not.toContain('second-password')
    expect(ofClass(changed, 'otp')[0]?.attrs.value).toBe('{{secret}}')
    expect(ofClass(changed, 'password')[0]?.attrs).not.toHaveProperty('value')
  })

  test('a field that is not secret shows its value and its class', async ({ page }) => {
    await openFixture(page, 'login-otp')
    const parts = await observePage(page, call)
    const phone = ofClass(parts, 'phone')
    expect(phone.map((item) => [item.name, item.attrs.value])).toEqual([['Mobile number', '9876543210']])
    const note = elements(parts).find((item) => item.name === 'Referral note')
    expect(note?.attrs).toMatchObject({ field: 'other', value: 'from a friend' })
  })

  test('the class of a select is in the reply, and a select has no value', async ({ page }) => {
    await openFixture(page, 'product')
    const size = elements(await observePage(page, call)).find((item) => item.name === 'Pack size')
    expect(size?.role).toBe('combobox')
    expect(size?.attrs.field).toBe('other')
    expect(size?.attrs).not.toHaveProperty('value')
  })

  test('the value of a field never enters the name of another element', async ({ page }) => {
    await openFixture(page, 'product')
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        'afterbegin',
        `<div style="padding: 60px 16px 0">
          <label for="target">Code <input maxlength="1" value="Z" aria-label="d1"><input maxlength="1" value="Z" aria-label="d2"><input maxlength="1" value="Z" aria-label="d3"><input maxlength="1" value="Z" aria-label="d4"></label>
          <input id="target">
          <button type="button"><input type="text" name="otp" value="5555"> Go</button>
          <button type="button"><input type="text" name="otp" value="6666"></button>
        </div>`,
      )
    })
    const parts = await observePage(page, call)
    const names = elements(parts).map((item) => item.name)
    expect(names).toContain('Code')
    expect(names).toContain('Go')
    const text = JSON.stringify(parts)
    for (const value of ['Z Z', '5555', '6666']) expect(text).not.toContain(value)
    expect(ofClass(parts, 'otp').filter((item) => item.attrs.value === '{{secret}}').length).toBeGreaterThanOrEqual(6)
  })

  test('number boxes that keep their value in the attribute leave no digit in a label, a button, a link, a heading or a labelledby name', async ({ page }) => {
    await openFixture(page, 'otp-label')
    const parts = await observePage(page, call)
    const boxes = ofClass(parts, 'otp')
    expect(boxes.length).toBeGreaterThanOrEqual(9)
    for (const box of boxes) expect(['{{secret}}', '']).toContain(box.attrs.value)
    const names = elements(parts).map((item) => item.name)
    for (const name of ['Code', 'Go', 'Open', 'Named by']) expect(names).toContain(name)
    expect(strings(parts).filter((text) => /\d/.test(text))).toEqual([])
  })

  test('the chosen month and year of a card expiry never leave the page, and a plain select keeps its options', async ({ page }) => {
    await openFixture(page, 'expiry-select')
    const parts = await observePage(page, call)
    const expiry = ofClass(parts, 'card')
    expect(expiry.map((item) => [item.role, item.attrs.value, item.options, item.attrs.options])).toEqual([
      ['combobox', '{{secret}}', [], undefined],
      ['combobox', '{{secret}}', [], undefined],
    ])
    expect(elements(parts).map((item) => item.name)).toContain('Expiry')
    expect(strings(parts).filter((text) => /\d/.test(text))).toEqual([])
    const slot = ofClass(parts, 'other')[0]
    expect(slot?.attrs.options).toBe(2)
    expect(slot?.options).toEqual([
      { text: 'Morning', selected: false },
      { text: 'Evening', selected: true },
    ])
    await page.evaluate(() => {
      for (const select of document.querySelectorAll('select[autocomplete^="cc-exp"]')) if (select instanceof HTMLSelectElement) select.selectedIndex = 0
    })
    expect(ofClass(await observePage(page, call), 'card').map((item) => item.attrs.value)).toEqual(['', ''])
  })

  for (const role of ['generic', 'none', 'presentation']) {
    test(`a secret input with the role ${role} shows no value and lifts none into a text item`, async ({ page }) => {
      await openFixture(page, 'product')
      await page.evaluate((inputRole) => {
        document.body.insertAdjacentHTML('afterbegin', `<div style="padding: 60px 16px 0"><div><input role="${inputRole}" name="otp" value="LEAKED-VALUE"></div></div>`)
      }, role)
      const parts = await observePage(page, call)
      expect(strings(parts).filter((text) => text.includes('LEAKED'))).toEqual([])
    })
  }

  test('the aria tree holds no value of an input or a text area', async ({ page }) => {
    await loadTestBundle(page, 'entries/aria-tree.ts')
    await gotoFixture(page, 'product')
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        'afterbegin',
        `<div style="padding: 60px 16px 0">
          <input value="LEAKED-TEXT"><input type="password" value="LEAKED-PASSWORD"><textarea>LEAKED-AREA</textarea>
          <div><input role="generic" value="LEAKED-GENERIC"></div><div><input role="none" value="LEAKED-NONE"></div>
        </div>`,
      )
    })
    const found = await page.evaluate(() => globalThis.__kyAria?.treeStrings() ?? [])
    expect(found.length).toBeGreaterThan(5)
    expect(found.filter((text) => text.includes('LEAKED'))).toEqual([])
  })

  test('card details are masked in the page, and a coupon in the same form is not', async ({ page }) => {
    await openFixture(page, 'card-form')
    const parts = await observePage(page, call)
    const fields = fieldItems(parts).map((item) => [item.name, item.attrs.field, item.attrs.value])
    expect(fields).toEqual([
      ['Card number', 'card', '{{secret}}'],
      ['Expiry', 'card', '{{secret}}'],
      ['CVV', 'cvv', '{{secret}}'],
      ['Name on card', 'card', '{{secret}}'],
      ['Coupon code', 'coupon', 'SAVE10'],
    ])
    const text = JSON.stringify(parts)
    for (const secret of ['4111', '12/29', '737']) expect(text).not.toContain(secret)
    expect(parts.stage).toBe('payment')
  })

  test('a filled search field has its class and its value', async ({ page }) => {
    await openFixture(page, 'location-prompt')
    const search = ofClass(await observePage(page, call), 'search')
    expect(search.map((item) => [item.name, item.attrs.value])).toEqual([['Search delivery location', '']])
  })
})

test.describe('stage and signals', () => {
  test('a login page with an OTP prompt', async ({ page }) => {
    await openFixture(page, 'login-otp')
    const parts = await observePage(page, call)
    expect(parts.stage).toBe('login')
    expect(parts.signals.otp_prompt).toBe(true)
    expect(parts.signals.login_wall).toBe(true)
    expect(parts.signals.challenge).toBeUndefined()
  })

  test('an open cart drawer is the cart stage with its count', async ({ page }) => {
    await openFixture(page, 'cart-drawer')
    const parts = await observePage(page, call)
    expect(parts.stage).toBe('cart')
    expect(parts.signals.cart_count).toBe(2)
  })

  test('a phone number form under a log in heading is a login, and the same form without the words is not', async ({ page }) => {
    await openFixture(page, 'login-phone')
    const parts = await observePage(page, call)
    expect(ofClass(parts, 'phone')).toHaveLength(1)
    expect(parts.stage).toBe('login')
    expect(parts.signals).toEqual({ login_wall: true })
    await page.evaluate(() => {
      const heading = document.querySelector('h1')
      if (heading !== null) heading.textContent = 'Where should we call you'
    })
    const plain = await observePage(page, call)
    expect(plain.stage).toBe('unknown')
    expect(plain.signals).toEqual({})
  })

  test('an address form with a sign in link in the header is an address, not a login', async ({ page }) => {
    await openFixture(page, 'address-form')
    const parts = await observePage(page, call)
    expect(parts.stage).toBe('address')
    expect(Object.fromEntries(fieldItems(parts).map((item) => [item.name, [item.attrs.field, item.attrs.value]]))).toEqual({
      'Full name': ['name', 'Test Buyer'],
      'Mobile number': ['phone', '9876543210'],
      'Flat, House no., Building': ['address_line1', '12B'],
      'Area, Street, Sector, Village': ['address_line2', ''],
      Pincode: ['pincode', '560001'],
      City: ['city', 'Bengaluru'],
      State: ['state', undefined],
    })
    expect(parts.signals).toEqual({})
  })

  test('order-placed text on an order URL is the confirmation stage', async ({ page }) => {
    await openFixture(page, 'order-success')
    expect((await observePage(page, call)).stage).toBe('confirmation')
  })

  test('a cart drawer parked off screen is not the cart stage, and it still gives the count', async ({ page }) => {
    await openFixture(page, 'cart-drawer', '#parked')
    const parts = await observePage(page, call)
    expect(parts.stage).toBe('listing')
    expect(parts.signals.cart_count).toBe(2)
  })

  test('a product page has the price without the struck MRP, and no cart count', async ({ page }) => {
    await openFixture(page, 'product')
    const parts = await observePage(page, call)
    expect(parts.stage).toBe('product')
    expect(parts.signals).toEqual({ price_inr: 194 })
    expect(parts.frames).toBeUndefined()
  })

  test('the MRP is skipped also when it comes first', async ({ page }) => {
    await openFixture(page, 'product')
    await page.evaluate(() => {
      const mrp = document.querySelector('.mrp')
      if (mrp !== null) mrp.parentElement?.prepend(mrp)
    })
    expect((await observePage(page, call)).signals.price_inr).toBe(194)
  })

  for (const [text, price] of [
    ['₹1,299.50', 1299.5],
    ['Rs. 349', 349],
    ['₹ 1,23,456', 123456],
    ['INR 99.9', 99.9],
    ['₹1,000,001', undefined],
  ] as const) {
    test(`the price ${text}`, async ({ page }) => {
      await openFixture(page, 'product')
      await page.evaluate((shown) => {
        const price = document.querySelector('.mrp')?.previousElementSibling
        if (price !== null && price !== undefined) price.textContent = shown
      }, text)
      expect((await observePage(page, call)).signals.price_inr).toBe(price)
    })
  }

  for (const [html, count] of [
    ['<a href="/cart">Cart (3)</a>', 3],
    ['<button>Cart <span>4</span></button>', 4],
    ['<div><span>1 item</span> <span>₹194</span> <button>View cart</button></div>', 1],
    ['<p>Your cart is empty</p>', 0],
    ['<button>Add to cart</button>', undefined],
    ['<a href="/cart">Cart 1200</a>', undefined],
    ['<span>Cart: 1200 items</span>', undefined],
    ['<span>Cart: 1,200 items</span>', undefined],
    ['<span>Cart: 12 items</span>', 12],
    ['<a href="/cart">Cart · 10 min delivery</a>', undefined],
  ] as const) {
    test(`the cart text ${html}`, async ({ page }) => {
      await openFixture(page, 'product')
      await page.evaluate((markup) => {
        const bar = document.querySelector('.cartbar')
        if (bar !== null) bar.innerHTML = markup
      }, html)
      expect((await observePage(page, call)).signals.cart_count).toBe(count)
    })
  }

  test('a Cloudflare challenge page', async ({ page }) => {
    await routeStub(page, 'https://challenges.cloudflare.com')
    await openFixture(page, 'challenge')
    const parts = await observePage(page, call)
    expect(parts.stage).toBe('challenge')
    expect(parts.signals.challenge).toBe(true)
    expect(parts.frames?.[0]).toMatchObject({ origin: 'https://challenges.cloudflare.com', class: 'challenge' })
  })

  test('an AWS WAF page with almost no text is a challenge, and a page with text and the same script is not', async ({ page }) => {
    await routeStub(page, 'https://abc123.us-east-1.token.awswaf.com', 'empty.js')
    await openFixture(page, 'challenge', '#waf')
    const bare = await observePage(page, call)
    expect(bare.stage).toBe('challenge')
    expect(bare.signals.challenge).toBe(true)
    await gotoFixture(page, 'challenge', '#waf-text')
    await page.reload()
    const normal = await observePage(page, { ...call, ref_base: 40_000_000 })
    expect(normal.stage).not.toBe('challenge')
    expect(normal.signals.challenge).toBeUndefined()
  })

  test('a challenge frame alone, with no challenge title and under 400 units of text, is a challenge page', async ({ page }) => {
    await routeStub(page, 'https://challenges.cloudflare.com')
    await openFixture(page, 'challenge', '#frame-only')
    expect(await page.title()).toBe('Verify to continue')
    expect(await page.evaluate(() => document.body.innerText.length)).toBeLessThan(400)
    const parts = await observePage(page, call)
    expect(parts.stage).toBe('challenge')
    expect(parts.signals.challenge).toBe(true)
  })

  test('a Turnstile widget on a page with text is not a challenge page', async ({ page }) => {
    await routeStub(page, 'https://challenges.cloudflare.com')
    await openFixture(page, 'challenge', '#widget')
    const parts = await observePage(page, call)
    expect(parts.stage).not.toBe('challenge')
    expect(parts.signals.challenge).toBeUndefined()
    expect(parts.frames?.[0]?.class).toBe('challenge')
  })

  test('a payment frame from the payment host list makes the payment stage', async ({ page }) => {
    await routeStub(page, 'https://api.razorpay.com')
    await routeStub(page, 'https://tracker.example')
    await openFixture(page, 'payment-frame')
    const parts = await observePage(page, { ...call, payment_hosts: ['razorpay.com'] })
    expect(parts.frames).toHaveLength(1)
    expect(parts.frames?.[0]).toMatchObject({ origin: 'https://api.razorpay.com', class: 'payment' })
    expect(parts.frames?.[0]?.covers).toBeGreaterThan(0)
    expect(parts.stage).toBe('payment')
  })

  test('the same frame without the host in the list is another frame, and the page is not a payment page', async ({ page }) => {
    await routeStub(page, 'https://api.razorpay.com')
    await openFixture(page, 'payment-frame')
    const parts = await observePage(page, call)
    expect(parts.frames?.[0]?.class).toBe('other')
    expect(parts.stage).not.toBe('payment')
  })

  test('a product with an out-of-stock tag and a Notify me control is out of stock, and the price stays', async ({ page }) => {
    await openFixture(page, 'out-of-stock')
    const parts = await observePage(page, call)
    expect(parts.signals.out_of_stock).toBe(true)
    expect(parts.signals.price_inr).toBe(349)
  })

  test('a sold-out card far from the main product does not make the page out of stock', async ({ page }) => {
    await openFixture(page, 'out-of-stock', '#in-stock')
    const parts = await observePage(page, call)
    expect(parts.signals.out_of_stock).toBeUndefined()
  })

  test('an app-download wall is the app_wall signal', async ({ page }) => {
    await openFixture(page, 'app-wall')
    const parts = await observePage(page, call)
    expect(parts.blocking[0]?.kind).toBe('app_wall')
    expect(parts.signals.app_wall).toBe(true)
    expect((await observePage(page, call)).signals.app_wall).toBe(true)
  })

  test('a location dialog is the location_prompt signal, and a header link is not', async ({ page }) => {
    await openFixture(page, 'location-prompt')
    expect((await observePage(page, call)).signals.location_prompt).toBe(true)
    await gotoFixture(page, 'location-prompt', '#header-only')
    await page.reload()
    expect((await observePage(page, { ...call, ref_base: 40_000_000 })).signals.location_prompt).toBeUndefined()
  })

  test('the runtime reads the stage and the signals without a change of the page DOM', async ({ page }) => {
    await routeStub(page, 'https://api.razorpay.com')
    await loadRuntime(page)
    await gotoFixture(page, 'payment-frame')
    const changes = await page.evaluate(async (input) => {
      let count = 0
      const observer = new MutationObserver((records) => {
        count += records.length
      })
      observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
      globalThis.__ky?.observe(input)
      await new Promise((resolve) => setTimeout(resolve, 50))
      count += observer.takeRecords().length
      observer.disconnect()
      return count
    }, { ...call, payment_hosts: ['razorpay.com'] })
    expect(changes).toBe(0)
  })
})
