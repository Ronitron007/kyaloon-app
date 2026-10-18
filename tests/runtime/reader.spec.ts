import { expect, test, type Page } from '@playwright/test'
import { ActBefore, SettleCall, SettleOutcome, type ObserveParts } from '../../src/agent/runtime/bridge'
import { act, contentItems, elements, fillCode, observe, open, refNamed, RUNTIME, stubFrames, type ElementItem } from './support'

const FIELD_ROLES = new Set(['textbox', 'spinbutton', 'combobox'])

function fields(parts: ObserveParts): Array<Pick<ElementItem, 'name' | 'attrs'>> {
  return elements([...parts.blocking.flatMap((layer) => layer.items), ...contentItems(parts)])
    .filter((item) => FIELD_ROLES.has(item.role))
    .map(({ name, attrs }) => ({ name, attrs }))
}

test.describe('login-otp.html', () => {
  test('stage login, otp_prompt, {{secret}} in each OTP box after the page fills 1234, and no value for the prefilled password', async ({ page }) => {
    await open(page, 'login-otp.html')
    const empty = await observe(page)
    expect(fields(empty).slice(1, 5)).toEqual(Array(4).fill({ name: expect.any(String), attrs: { value: '', field: 'otp' } }))

    await fillCode(page, '1234')
    const filled = await observe(page)
    expect(filled.stage).toBe('login')
    expect(filled.signals).toEqual({ login_wall: true, otp_prompt: true })
    expect(fields(filled)).toEqual([
      { name: 'Mobile number', attrs: { value: '9876543210', field: 'phone' } },
      { name: 'Enter OTP', attrs: { value: '{{secret}}', field: 'otp' } },
      { name: '', attrs: { value: '{{secret}}', field: 'otp' } },
      { name: '', attrs: { value: '{{secret}}', field: 'otp' } },
      { name: '', attrs: { value: '{{secret}}', field: 'otp' } },
      { name: 'Password', attrs: { field: 'password' } },
    ])
    expect(JSON.stringify(filled)).not.toContain('hunter2')
  })

  test('a dialog with no name whose first node is a prefilled one-time code shows the code nowhere', async ({ page }) => {
    await open(page, 'login-otp.html')
    await page.evaluate(() => {
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      dialog.style.cssText = 'position:fixed;left:10%;top:30%;width:80%;height:30%;z-index:5;background:#fff'
      dialog.innerHTML = '<input autocomplete="one-time-code" value="482916"><button type="button">Verify</button>'
      document.body.append(dialog)
    })
    const parts = await observe(page)
    expect(parts.blocking.map((layer) => layer.label)).toEqual(['Verify'])
    expect(fields(parts)[0]).toEqual({ name: '', attrs: { value: '{{secret}}', field: 'otp' } })
    expect(JSON.stringify(parts)).not.toContain('482916')
  })
})

test.describe('phone-login.html', () => {
  test('a phone field whose label also mentions an OTP is phone: input_text types into it, and otp_prompt is absent', async ({ page }) => {
    await open(page, 'phone-login.html')
    const parts = await observe(page)
    expect(fields(parts)).toEqual([
      { name: 'Mobile number We will send an OTP to this number', attrs: { value: '', field: 'phone' } },
      { name: 'Enter mobile number to receive OTP', attrs: { value: '', field: 'phone' } },
    ])
    expect(parts.signals).toEqual({ login_wall: true })
    for (const selector of ['#mobile', '#whatsapp']) {
      expect(await act(page, { type: 'input_text', selector, text: '9876543210' }), selector).toMatchObject({ status: 'ok' })
      await expect(page.locator(selector)).toHaveValue('9876543210')
    }
  })
})

test.describe('sent-code.html', () => {
  test('the label Enter the 6 digit code sent to your phone gives otp and {{secret}}, and the code that the page fills shows nowhere', async ({ page }) => {
    await open(page, 'sent-code.html')
    const parts = await observe(page)
    expect(fields(parts)).toEqual([{ name: 'Enter the 6 digit code sent to your phone', attrs: { value: '{{secret}}', field: 'otp' } }])
    expect(JSON.stringify(parts)).not.toContain('482916')
  })
})

test.describe('cart-drawer.html', () => {
  test('stage cart and cart_count 2', async ({ page }) => {
    await open(page, 'cart-drawer.html')
    const parts = await observe(page)
    expect(parts.stage).toBe('cart')
    expect(parts.signals.cart_count).toBe(2)
  })
})

test.describe('cart-page.html', () => {
  const ORIGIN = 'https://shop.test'

  async function openAt(page: Page, path: string): Promise<void> {
    await page.addInitScript({ path: RUNTIME })
    await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ path: `${test.info().config.rootDir}/pages/cart-page.html` }))
    await page.goto(`${ORIGIN}${path}`)
  }

  test('a cart page that shows an error and no count gives no cart_count: the cart is not verified, not empty', async ({ page }) => {
    await openAt(page, '/cart')
    const parts = await observe(page)
    expect(parts.stage).toBe('cart')
    expect(parts.signals).toEqual({})
  })

  test('a cart page that shows only its title gives no cart_count', async ({ page }) => {
    await openAt(page, '/cart')
    await page.evaluate(() => document.querySelector('.cart-body')?.remove())
    expect((await observe(page)).signals).toEqual({})
  })

  test('a cart page that says the cart is empty gives cart_count 0', async ({ page }) => {
    await openAt(page, '/cart')
    for (const words of ['Your cart is empty', "You don't have any items in your cart", 'No items in your bag', 'आपका कार्ट खाली है']) {
      await page.evaluate((text) => {
        const body = document.querySelector('.cart-body')
        if (body === null) throw new Error('cart-page.html has no cart body')
        body.innerHTML = `<div>${text}</div><button type="button">Start Shopping</button>`
      }, words)
      expect((await observe(page)).signals, words).toEqual({ cart_count: 0 })
    }
  })

  test('cart_count_delta -1 is ok when the cart page goes from 1 item to a cart that it says is empty', async ({ page }) => {
    await openAt(page, '/cart')
    await page.evaluate(() => {
      const body = document.querySelector('.cart-body')
      if (body === null) throw new Error('cart-page.html has no cart body')
      body.innerHTML = '<div class="cart-shipment">Shipment of 1 item</div><button type="button" class="remove">Remove</button>'
    })
    const parts = await observe(page)
    const before = ActBefore.parse({ href: await page.evaluate(() => location.href), cart_count: parts.signals.cart_count, stage: parts.stage })
    expect(before.cart_count).toBe(1)
    const call = SettleCall.parse({ action: { type: 'click', selector: '.remove', expect: { kind: 'cart_count_delta', delta: -1 } }, before, poll_ms: 100, quiet_ms: 300, cap_ms: 2000 })
    const outcome = await page.evaluate((settleCall) => {
      setTimeout(() => {
        const body = document.querySelector('.cart-body')
        if (body !== null) body.innerHTML = '<div>Your cart is empty</div>'
      }, 300)
      return globalThis.__ky.settle(settleCall)
    }, call)
    expect(SettleOutcome.parse(outcome).result).toBe('ok')
  })

  test('a cart page with an Empty cart button and no count gives no cart_count', async ({ page }) => {
    await openAt(page, '/cart')
    await page.evaluate(() => {
      const body = document.querySelector('.cart-body')
      if (body === null) throw new Error('cart-page.html has no cart body')
      body.innerHTML = '<div>Whey Protein</div><button type="button">Empty cart</button>'
    })
    expect((await observe(page)).signals).toEqual({})
  })

  test('a cart page that shows a count gives that cart_count', async ({ page }) => {
    await openAt(page, '/cart')
    await page.evaluate(() => {
      const body = document.querySelector('.cart-body')
      if (body === null) throw new Error('cart-page.html has no cart body')
      body.innerHTML = '<div class="cart-shipment">Shipment of 2 items</div><div>₹540</div>'
    })
    expect((await observe(page)).signals.cart_count).toBe(2)
  })

  test('off the cart stage, a cart control with no count still gives cart_count 0', async ({ page }) => {
    await openAt(page, '/account')
    const parts = await observe(page)
    expect(parts.stage).not.toBe('cart')
    expect(parts.signals.cart_count).toBe(0)
  })
})

test.describe('product.html', () => {
  test('stage product and price_inr 194; a struck-through price before it does not count', async ({ page }) => {
    await open(page, 'product.html')
    const parts = await observe(page)
    expect(parts.stage).toBe('product')
    expect(parts.signals).toEqual({ price_inr: 194, out_of_stock: false })

    await page.evaluate(() => {
      const mrp = document.querySelector('.mrp')
      const now = document.querySelector('.now')
      if (mrp === null || now === null) throw new Error('product.html has no price block')
      mrp.textContent = '₹349'
      now.before(mrp)
    })
    expect((await observe(page)).signals.price_inr).toBe(194)
  })

  test('a price in the page header, as in a free delivery strip, is not price_inr', async ({ page }) => {
    await open(page, 'product.html')
    await page.evaluate(() => {
      const strip = document.createElement('div')
      strip.innerHTML = 'Free delivery above <b>₹199</b>'
      document.querySelector('header')?.prepend(strip)
    })
    expect((await observe(page)).signals.price_inr).toBe(194)
  })

  test('a price in the header of an article is price_inr, because that header is not the page banner', async ({ page }) => {
    await open(page, 'product.html')
    await page.evaluate(() => {
      const article = document.createElement('article')
      article.innerHTML = '<header><span>₹179</span></header>'
      document.querySelector('h1')?.after(article)
    })
    expect((await observe(page)).signals.price_inr).toBe(179)
  })

  test('a price on the second screen is price_inr when the first screen shows no price', async ({ page }) => {
    await open(page, 'product.html')
    await page.evaluate(() => {
      const spacer = document.createElement('div')
      spacer.style.height = `${window.innerHeight}px`
      document.querySelector('.price')?.before(spacer)
    })
    expect(await page.evaluate(() => (document.querySelector('.price .now')?.getBoundingClientRect().top ?? 0) > window.innerHeight)).toBe(true)
    expect((await observe(page)).signals.price_inr).toBe(194)
  })

  test('a location dialog sets location_prompt', async ({ page }) => {
    await open(page, 'product.html')
    await page.evaluate(() => {
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      dialog.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:45%;z-index:20;background:#fff'
      dialog.innerHTML = '<h2>Select your delivery location</h2><button type="button">Detect my location</button>'
      document.body.append(dialog)
    })
    expect((await observe(page)).signals.location_prompt).toBe(true)
  })
})

test.describe('seo-heading.html', () => {
  test('price_inr and out_of_stock come from the first screen: the only h1 is an SEO title far below, and the cart total is not the price', async ({ page }) => {
    await open(page, 'seo-heading.html')
    expect(await page.evaluate(() => (document.querySelector('h1')?.getBoundingClientRect().top ?? 0) > 2 * window.innerHeight)).toBe(true)
    expect((await observe(page)).signals).toEqual({ cart_count: 2, price_inr: 4407, out_of_stock: false })

    await page.evaluate(() => window.scrollTo(0, 2 * window.innerHeight))
    expect((await observe(page)).signals).toEqual({ cart_count: 2, price_inr: 4407, out_of_stock: false })
  })

  test('a quantity stepper with icon buttons in place of Add to cart keeps out_of_stock false', async ({ page }) => {
    await open(page, 'seo-heading.html')
    expect(await act(page, { type: 'click', ref: refNamed(await observe(page), 'Add to cart') })).toMatchObject({ status: 'ok' })
    await expect(page.locator('.add-bar .stepper')).toBeVisible()
    expect((await observe(page)).signals).toEqual({ cart_count: 2, price_inr: 4407, out_of_stock: false })
  })
})

test.describe('listing.html', () => {
  test('a listing with three priced cards on the first screen gives no price_inr and no out_of_stock', async ({ page }) => {
    await open(page, 'listing.html')
    const parts = await observe(page)
    expect(parts.stage).toBe('listing')
    expect(parts.signals).toEqual({})
  })

  test('a listing whose three priced cards sit on the second screen gives no price_inr', async ({ page }) => {
    await open(page, 'listing.html')
    await page.evaluate(() => {
      const spacer = document.createElement('div')
      spacer.style.height = `${window.innerHeight}px`
      document.querySelector('.grid')?.before(spacer)
    })
    expect(await page.evaluate(() => (document.querySelector('.card')?.getBoundingClientRect().top ?? 0) > window.innerHeight)).toBe(true)
    const parts = await observe(page)
    expect(parts.stage).toBe('listing')
    expect(parts.signals).toEqual({})
  })
})

test.describe('challenge.html', () => {
  test('stage challenge, the challenge signal, and a challenge frame', async ({ page }) => {
    const served = await stubFrames(page)
    await open(page, 'challenge.html')
    expect(served).toEqual(['https://challenges.cloudflare.com'])
    const parts = await observe(page)
    expect(parts.stage).toBe('challenge')
    expect(parts.signals.challenge).toBe(true)
    expect(parts.frames?.[0]).toEqual({ origin: 'https://challenges.cloudflare.com', class: 'challenge', covers: expect.any(Number) })
    expect(parts.frames?.[0]?.covers).toBeGreaterThan(0)
  })
})

test.describe('payment-frame.html', () => {
  test('the Razorpay frame is a payment frame and comes first, and the stage is payment', async ({ page }) => {
    const served = await stubFrames(page)
    await open(page, 'payment-frame.html')
    expect(served.sort()).toEqual(['https://api.razorpay.com', 'https://td.doubleclick.net'])
    const parts = await observe(page, { payment_hosts: ['razorpay.com'] })
    expect(parts.frames).toEqual([
      { origin: 'https://api.razorpay.com', class: 'payment', covers: 100 },
      { origin: 'https://td.doubleclick.net', class: 'other', covers: 0 },
    ])
    expect(parts.stage).toBe('payment')

    const withoutHosts = await observe(page)
    expect(withoutHosts.frames?.map((frame) => frame.class)).toEqual(['other', 'other'])
    expect(withoutHosts.stage).not.toBe('payment')
  })
})

test.describe('out-of-stock.html', () => {
  test('out_of_stock is true on a product page', async ({ page }) => {
    await open(page, 'out-of-stock.html')
    const parts = await observe(page)
    expect(parts.stage).toBe('product')
    expect(parts.signals).toEqual({ price_inr: 194, out_of_stock: true })
  })
})
