import { expect, test } from '@playwright/test'
import { ObserveCall, ObserveParts } from '../../src/agent/runtime/bridge'
import { DOCUMENT_REF_SPAN } from '../../src/agent/runtime/refs'
import { act, contentItems, elements, loadEntry, observe, open, REF_BASE, refNamed, type Item } from './support'

function names(items: Item[]): string[] {
  return elements(items).map((item) => item.name)
}

function line(item: Item): string {
  switch (item.kind) {
    case 'element': {
      const attrs = Object.entries(item.attrs).map(([key, value]) => (value === true ? key : `${key}=${JSON.stringify(value)}`))
      return [`${item.fresh ? '*' : ''}${item.role} ${JSON.stringify(item.name)}`, ...attrs].join(' ')
    }
    case 'heading':
      return `heading ${item.level} ${JSON.stringify(item.text)}`
    case 'list':
      return `list ${JSON.stringify(item.text)} items=${item.items} loaded=${item.loaded}`
    default:
      return `${item.kind} ${JSON.stringify(item.text)}`
  }
}

test.describe('app-wall.html', () => {
  test('the app wall is a blocking layer, Continue on web has a ref, and nothing under the layer is content', async ({ page }) => {
    await open(page, 'app-wall.html')
    const parts = await observe(page)

    expect(parts.blocking.map((layer) => [layer.kind, layer.label, layer.covers])).toEqual([['app_wall', 'Get the blinkit app', 38]])
    const layer = parts.blocking[0]
    expect(layer?.items.map(line)).toEqual([
      'img "Close Slider"',
      'img "blinkit"',
      'heading 2 "Get the blinkit app"',
      'generic "Rated 4.8 by 1 Cr+ users"',
      'generic "Download the app now"',
      'generic "Continue on web"',
    ])
    expect(elements(layer?.items ?? []).find((item) => item.name === 'Continue on web')?.ref).toBeGreaterThan(REF_BASE)
    expect(parts.stage).toBe('product')
    expect(parts.signals).toEqual({ price_inr: 194, out_of_stock: false, app_wall: true })

    const addIsUnderTheSheet = await page.evaluate(() => {
      const sheet = document.querySelector('.sheet')?.getBoundingClientRect()
      const add = document.querySelector('[data-add]')?.getBoundingClientRect()
      return sheet !== undefined && add !== undefined && add.top >= sheet.top
    })
    expect(addIsUnderTheSheet).toBe(true)
    const content = contentItems(parts)
    expect(names(content)).toContain('Go back')
    expect(names(content)).not.toContain('ADD')
  })

  test('a click on the Continue on web ref removes the layer', async ({ page }) => {
    await open(page, 'app-wall.html')
    const ref = elements((await observe(page)).blocking[0]?.items ?? []).find((item) => item.name === 'Continue on web')?.ref
    if (ref === undefined) throw new Error('the app wall shows no Continue on web element')
    expect(await act(page, { type: 'click', ref })).toMatchObject({ status: 'ok', detail: 'method:pointer' })

    const after = await observe(page)
    expect(after.blocking).toEqual([])
    expect(after.signals.app_wall).toBeUndefined()
    expect(names(contentItems(after))).toContain('ADD')
  })

  test('the image-only close control has a ref and the name of its alt text, in a dialog that the page hides from aria, and a click on it removes the layer', async ({ page }) => {
    await open(page, 'app-wall.html')
    const close = elements((await observe(page)).blocking[0]?.items ?? []).find((item) => item.name === 'Close Slider')
    expect(close).toMatchObject({ role: 'img', ref: expect.any(Number) })
    if (close === undefined) throw new Error('the app wall shows no Close Slider element')
    expect(await act(page, { type: 'click', ref: close.ref })).toMatchObject({ status: 'ok' })

    const after = await observe(page)
    expect(after.blocking).toEqual([])
    expect(after.signals.app_wall).toBeUndefined()
  })
})

test.describe('product.html', () => {
  test('refs sit above the base, stay the same between reads, and only a new element is fresh; the first base wins', async ({ page }) => {
    await open(page, 'product.html')
    const first = await observe(page)
    const second = await observe(page)

    const firstRefs = elements(contentItems(first)).map((item) => item.ref)
    expect(firstRefs.length).toBeGreaterThan(5)
    for (const ref of firstRefs) {
      expect(ref).toBeGreaterThan(REF_BASE)
      expect(ref).toBeLessThan(400000)
    }
    expect(elements(contentItems(second)).map((item) => item.ref)).toEqual(firstRefs)
    expect(elements(contentItems(first)).filter((item) => item.fresh)).toEqual([])
    expect(elements(contentItems(second)).filter((item) => item.fresh)).toEqual([])

    await page.evaluate(() => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = 'Notify me'
      document.querySelector('.price')?.before(button)
    })
    const third = await observe(page)
    expect(elements(contentItems(third)).filter((item) => item.fresh).map((item) => item.name)).toEqual(['Notify me'])

    const fourth = await observe(page, { ref_base: 400000 })
    const fourthRefs = elements(contentItems(fourth)).map((item) => item.ref)
    expect(fourthRefs).toEqual(elements(contentItems(third)).map((item) => item.ref))
    for (const ref of fourthRefs) expect(ref).toBeLessThan(400000)
    expect(elements(contentItems(fourth)).filter((item) => item.fresh)).toEqual([])
  })

  test('a call that gives no ref leaves the base open, so the next base wins; after the first ref, a later base has no effect', async ({ page }) => {
    await open(page, 'product.html')
    expect(await act(page, { type: 'click', ref: REF_BASE + 1 })).toMatchObject({ status: 'not_run', reason: 'ref_unknown' })

    const first = await observe(page, { ref_base: 400000 })
    const firstRefs = elements(contentItems(first)).map((item) => item.ref)
    expect(firstRefs.length).toBeGreaterThan(5)
    for (const ref of firstRefs) {
      expect(ref).toBeGreaterThan(400000)
      expect(ref).toBeLessThan(500000)
    }

    await page.evaluate(() => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = 'Notify me'
      document.querySelector('.price')?.before(button)
    })
    const second = elements(contentItems(await observe(page, { ref_base: 500000 })))
    expect(second.filter((item) => item.fresh).map((item) => item.name)).toEqual(['Notify me'])
    for (const { ref } of second) {
      expect(ref).toBeGreaterThan(400000)
      expect(ref).toBeLessThan(500000)
    }
  })

  test('three observes cause no DOM mutation and leave nothing on the elements', async ({ page }) => {
    await open(page, 'product.html')
    await page.evaluate(() => {
      const counter = window as Window & { __mutations?: number }
      counter.__mutations = 0
      const observer = new MutationObserver((records) => {
        counter.__mutations = (counter.__mutations ?? 0) + records.length
      })
      observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
    })
    for (let call = 0; call < 3; call++) await observe(page)
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)))

    expect(await page.evaluate(() => (window as Window & { __mutations?: number }).__mutations)).toBe(0)
    const ownProperties = await page.evaluate(() => {
      const add = document.querySelector('[data-add]')
      const heading = document.querySelector('h1')
      return [add, heading].map((element) => {
        if (element === null) throw new Error('product.html has no ADD control or no h1')
        return [Object.getOwnPropertyNames(element), Object.getOwnPropertySymbols(element).length]
      })
    })
    expect(ownProperties).toEqual([
      [[], 0],
      [[], 0],
    ])
  })

  test('offscreen counts, at most five landmarks in document order, and the screen index after one viewport of scroll', async ({ page }) => {
    await open(page, 'product.html')
    const top = await observe(page)
    expect(top.view).toEqual({ screen: 1, screens: expect.any(Number), width: 390, height: 664, scrolled: 0 })
    expect(top.view?.screens).toBeGreaterThan(2)
    expect(top.offscreen?.above).toBe(0)
    expect(top.offscreen?.below).toBeGreaterThan(0)
    expect(top.offscreen?.landmarks_below).toEqual(['Product Details', 'Highlights', 'Info', 'Similar products', 'People also bought'])

    await page.evaluate(() => window.scrollTo(0, window.innerHeight))
    const scrolled = await observe(page)
    expect(scrolled.view?.screen).toBe(2)
    expect(scrolled.view?.scrolled).toBeGreaterThan(0)
    expect(scrolled.offscreen?.above).toBeGreaterThan(0)
    expect(scrolled.offscreen?.landmarks_below).not.toContain('Product Details')
    expect(contentItems(scrolled).map(line)).toContain('text "Contains sodium, potassium and magnesium"')
    expect(elements(contentItems(scrolled)).length).toBeGreaterThan(0)
    expect(elements(contentItems(scrolled)).filter((item) => item.fresh)).toEqual([])
  })

  test('a registry near the end of its window shows new elements as text items and does not throw', async ({ page }) => {
    await loadEntry(page, 'entries/near-full.ts')
    await open(page, 'product.html')
    const call = ObserveCall.parse({ ref_base: REF_BASE, payment_hosts: [] })
    const parts = ObserveParts.parse(await page.evaluate((input) => globalThis.__kyNearFull?.observe(input), call))
    const content = contentItems(parts)
    expect(elements(content).map((item) => [item.name, item.ref])).toEqual([
      ['Go back', REF_BASE + DOCUMENT_REF_SPAN - 2],
      ['Search "milk"', REF_BASE + DOCUMENT_REF_SPAN - 1],
    ])
    expect(content).toContainEqual({ kind: 'text', text: 'Share' })
    expect(content).toContainEqual({ kind: 'text', text: 'ADD' })
  })

  test('a label of 200 characters is cut to at most 120 units with …, and a < in a label becomes ‹', async ({ page }) => {
    await open(page, 'product.html')
    await page.evaluate(() => {
      const brand = document.querySelector('.brand')
      if (brand) brand.textContent = 'T'.repeat(200)
    })
    const parts = await observe(page)
    const link = elements(contentItems(parts)).find((item) => item.role === 'link')
    expect(link?.name.length).toBeLessThanOrEqual(120)
    expect(link?.name.endsWith('…')).toBe(true)
    expect(link?.name.startsWith('TTTT')).toBe(true)
    expect(names(contentItems(parts))).toContain('2 x 20 tablets ‹best value> ₹379')
  })

  test('the first screen reads like the product golden: sticky header, search value, radios, prices and the ADD control', async ({ page }) => {
    await open(page, 'product.html')
    const parts = await observe(page)
    expect(contentItems(parts).map(line)).toEqual([
      'button "Go back" pos="sticky_top"',
      'textbox "Search \\"milk\\"" value="" field="search" pos="sticky_top"',
      'button "Share" pos="sticky_top"',
      'img "Fast&Up Reload Electrolyte Drink - Lemon Flavour"',
      'link "Fast&Up"',
      'heading 1 "Fast&Up Reload Electrolyte Drink - Lemon Flavour, 20 Effervescent Tablets"',
      'text "Delivery in 10 minutes"',
      'text "Select Unit"',
      'radio "20 tablets ₹194" checked',
      'radio "2 x 20 tablets ‹best value> ₹379"',
      'text "₹194"',
      'text "MRP ₹349"',
      'text "44% OFF"',
      'text "(Inclusive of all taxes)"',
      'generic "ADD"',
    ])
    expect(parts.stage).toBe('product')
    expect(parts.signals).toEqual({ price_inr: 194, out_of_stock: false })
    expect(parts.frames).toBeUndefined()
    expect(parts.blocking).toEqual([])
    expect('items' in parts.content && parts.content.truncated).toBe(0)
  })

  test('one observe on product.html takes under 500 ms', async ({ page }) => {
    await open(page, 'product.html')
    await observe(page)
    const ms = await page.evaluate((call) => {
      const start = performance.now()
      globalThis.__ky.observe(call)
      return performance.now() - start
    }, ObserveCall.parse({ ref_base: REF_BASE, payment_hosts: [] }))
    test.info().annotations.push({ type: 'observe_ms', description: ms.toFixed(1) })
    expect(ms).toBeLessThan(500)
  })
})

test.describe('many.html', () => {
  test('a page with 3,000 buttons and about 40 in view numbers only the elements it shows, in reply order with no gap', async ({ page }) => {
    await open(page, 'many.html')
    expect(await page.evaluate(() => document.querySelectorAll('button').length)).toBe(3000)
    const shown = elements(contentItems(await observe(page))).map((item) => item.ref)
    expect(shown.length).toBeGreaterThanOrEqual(30)
    expect(shown.length).toBeLessThanOrEqual(50)
    expect(shown).toEqual(shown.map((_, index) => REF_BASE + index + 1))

    await page.evaluate(() => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = 'Added at the top'
      document.body.prepend(button)
    })
    expect(refNamed(await observe(page), 'Added at the top')).toBe(REF_BASE + shown.length + 1)
  })

  test('101 views of 1,000 new buttons each never give a ref at or past the next base', async ({ page }) => {
    await open(page, 'many.html')
    const peaks = await page.evaluate((call) => {
      const fill: unknown = Reflect.get(window, 'fillGrid')
      if (typeof fill !== 'function') throw new Error('the page has no fillGrid')
      const peaks: number[] = []
      for (let view = 1; view <= 101; view += 1) {
        fill(1000, `View ${view} item`)
        const parts = globalThis.__ky.observe(call)
        const refs = 'items' in parts.content ? parts.content.items.flatMap((item) => (item.kind === 'element' ? [item.ref] : [])) : []
        peaks.push(Math.max(...refs))
      }
      return peaks
    }, ObserveCall.parse({ ref_base: REF_BASE, payment_hosts: [] }))
    expect(peaks).toHaveLength(101)
    expect(peaks[0]).toBeGreaterThan(REF_BASE)
    for (const peak of peaks) expect(peak).toBeLessThan(REF_BASE + DOCUMENT_REF_SPAN)
  })
})

test.describe('long-text.html', () => {
  test('text far below the fold in a long box counts as offscreen, not as content', async ({ page }) => {
    await open(page, 'long-text.html')
    const box = await page.evaluate(() => {
      const rect = document.querySelector('.long')?.getBoundingClientRect()
      return { top: rect?.top ?? Number.POSITIVE_INFINITY, bottom: rect?.bottom ?? 0, viewport: window.innerHeight }
    })
    expect(box.top).toBeLessThan(box.viewport)
    expect(box.bottom).toBeGreaterThan(box.viewport + 2000)

    const top = await observe(page)
    expect(contentItems(top).map(line)).toEqual(['text "Text at the top of the long box"', 'text "A tall paragraph that starts in view."'])
    expect(top.offscreen).toEqual({ above: 0, below: 1 })

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const end = await observe(page)
    expect(contentItems(end).map(line)).toEqual(['text "A tall paragraph that starts in view."', 'text "Text far below the fold"'])
    expect(end.offscreen).toEqual({ above: 1, below: 0 })
  })
})

test.describe('seo-heading.html', () => {
  test('an icon glyph is not a text item, but a quantity 1, a lone ₹, a size letter, the − and + of a plain stepper, and a split % stay', async ({ page }) => {
    await open(page, 'seo-heading.html')
    const lines = contentItems(await observe(page)).map(line)
    expect(lines).toContain('text "Delivery in 8 minutes"')
    expect(lines).not.toContain('text "œ"')
    expect(lines).not.toContain('text "!"')

    await page.evaluate(() => {
      const bar = document.querySelector('.add-bar')
      if (bar === null) throw new Error('seo-heading.html has no add bar')
      bar.innerHTML = '<div style="display:flex;gap:8px"><div>₹</div><div>4,407</div><div>M</div><div>1</div></div><div style="display:flex;gap:8px"><div>−</div><div>2</div><div>+</div><div>20</div><div>%</div><button type="button">Buy</button></div>'
    })
    const kept = contentItems(await observe(page)).map(line)
    expect(kept).toEqual(expect.arrayContaining(['text "₹"', 'text "4,407"', 'text "M"', 'text "1"', 'text "−"', 'text "2"', 'text "+"', 'text "20"', 'text "%"']))
    expect(kept).not.toContain('text "œ"')
    expect(kept).not.toContain('text "!"')
  })
})

test.describe('plain-controls.html', () => {
  test('a plain span or div where the pointer cursor starts is a generic element, but not inside a link or a button, and not with display contents; its children get no ref, plain text stays text, and each text in a bottom bar with no control in it is a generic element', async ({ page }) => {
    await open(page, 'plain-controls.html')
    expect(contentItems(await observe(page)).map(line)).toEqual([
      'text "Example Store"',
      'text "Delivering to Sector 50, Gurugram"',
      'generic "Change"',
      'heading 2 "Bestsellers"',
      'generic "See all"',
      'generic "Avvatar Whey Protein, 1 kg ₹2,199 ₹2,999"',
      'link "Optimum Gold Standard Whey Buy"',
      'button "Notify me"',
      'text "Deliver to Home Edit"',
      'generic "Open Avvatar Whey"',
      'text "Price ₹2,199"',
      'text "Prices include all taxes."',
      'generic "1 item" pos="sticky_bottom"',
      'generic "₹ 4407" pos="sticky_bottom"',
      'generic "View Cart" pos="sticky_bottom"',
      'text "907 g"',
      'text "₹4,407"',
      'button "ADD" pos="sticky_bottom"',
    ])
  })

  test('a click on View Cart in a bottom bar with no control in it reaches the click listener of the page', async ({ page }) => {
    await open(page, 'plain-controls.html')
    expect(await act(page, { type: 'click', ref: refNamed(await observe(page), 'View Cart') })).toMatchObject({ status: 'ok' })
    expect(await page.evaluate(() => Reflect.get(window, 'clicks'))).toEqual(['view-cart'])
  })

  test('a click on the ref of a plain span or a plain div reaches the click listener of the page', async ({ page }) => {
    await open(page, 'plain-controls.html')
    const parts = await observe(page)
    for (const name of ['Change', 'See all']) expect(await act(page, { type: 'click', ref: refNamed(parts, name) })).toMatchObject({ status: 'ok' })
    expect(await page.evaluate(() => Reflect.get(window, 'clicks'))).toEqual(['change-address', 'see-all'])
  })
})

test.describe('plain-controls.html: bottom bars', () => {
  test('a bar is bare only when no element under its fixed element is a control, also when the fixed element has pointer-events none', async ({ page }) => {
    await open(page, 'plain-controls.html')
    await page.evaluate(() => {
      const bar = document.querySelector('.product-bar')
      if (!(bar instanceof HTMLElement)) throw new Error('plain-controls.html has no product bar')
      bar.style.pointerEvents = 'none'
      for (const child of bar.children) if (child instanceof HTMLElement) child.style.pointerEvents = 'auto'
    })
    expect(contentItems(await observe(page)).map(line).slice(-3)).toEqual(['text "907 g"', 'text "₹4,407"', 'button "ADD" pos="sticky_bottom"'])
  })

  test('a sticky bar with top 0 is not a bottom bar, also when it sits low on the screen', async ({ page }) => {
    await open(page, 'plain-controls.html')
    await page.evaluate(() => {
      const spacer = document.createElement('div')
      const header = document.createElement('div')
      header.textContent = 'Bestsellers this week'
      header.style.cssText = 'position:sticky;top:0;padding:8px 12px;background:#fff;font-weight:600'
      document.querySelector('.note')?.after(spacer, header)
      const box = header.getBoundingClientRect()
      spacer.style.height = `${Math.max(0, innerHeight * 0.75 - box.height / 2 - box.top)}px`
    })
    expect(contentItems(await observe(page)).map(line)).toContain('text "Bestsellers this week"')
  })

  test('in a bare bottom bar, an icon glyph is not an element, and a text with an inline child is one generic element', async ({ page }) => {
    await open(page, 'plain-controls.html')
    await page.evaluate(() => {
      document.querySelector('.cart-bar .view')?.insertAdjacentHTML('afterbegin', '<div>œ</div>')
      const count = Array.from(document.querySelectorAll('.cart-bar div')).find((element) => element.textContent === '1 item')
      if (count === undefined) throw new Error('plain-controls.html has no item count in the cart bar')
      count.innerHTML = '<strong>1</strong> item'
    })
    const lines = contentItems(await observe(page)).map(line)
    expect(lines).toEqual(expect.arrayContaining(['generic "1 item" pos="sticky_bottom"', 'generic "₹ 4407" pos="sticky_bottom"', 'generic "View Cart" pos="sticky_bottom"']))
    expect(lines.filter((text) => text.includes('œ'))).toEqual([])
  })

  test('a known limit: a cart bar that shares its fixed element with links gets no ref', async ({ page }) => {
    await open(page, 'plain-controls.html')
    await page.evaluate(() => {
      const cart = document.querySelector('.cart-bar')
      if (!(cart instanceof HTMLElement)) throw new Error('plain-controls.html has no cart bar')
      const holder = document.createElement('div')
      holder.style.cssText = 'position:fixed;left:0;right:0;bottom:64px;z-index:10;background:#fff'
      cart.style.position = 'static'
      holder.append(cart)
      holder.insertAdjacentHTML('beforeend', '<nav style="display:flex;gap:24px;padding:4px 12px"><a href="#home">Home</a><a href="#offers">Offers</a></nav>')
      document.body.append(holder)
    })
    const lines = contentItems(await observe(page)).map(line)
    expect(lines).toEqual(expect.arrayContaining(['text "1 item"', 'text "₹ 4407"', 'text "View Cart"', 'link "Home" pos="sticky_bottom"']))
  })
})

test.describe('layers.html', () => {
  test('a bottom sheet, a banner and a modal, top first; a button under the fixed header or the modal is not content; a feed with a ref is generic', async ({ page }) => {
    await open(page, 'layers.html')
    const parts = await observe(page)

    expect(parts.blocking.map((layer) => [layer.kind, layer.label, layer.covers])).toEqual([
      ['modal', 'Confirm', 16],
      ['banner', 'Cookie notice', 10],
      ['bottom_sheet', 'Bottom sheet', 40],
    ])
    expect(parts.blocking[0]?.items.map(line)).toEqual(['heading 2 "Confirm"', 'button "Yes"', 'button "No"'])
    expect(parts.blocking[2]?.items.map(line)).toEqual(['heading 2 "Bottom sheet"', 'button "Sheet action"'])

    const content = contentItems(parts)
    expect(names(content)).toContain('Visible')
    expect(names(content)).not.toContain('Under header')
    expect(names(content)).not.toContain('Under modal')
    expect(elements(content).find((item) => item.name === 'Offers feed')).toMatchObject({ role: 'generic', attrs: {} })
    expect(content.map(line)).toContain('text "Offer one: 10% off on first order"')
  })

  test('nine dialogs give eight layers, and a layer with 40 buttons shows 30 items', async ({ page }) => {
    await open(page, 'layers.html')
    await page.evaluate(() => {
      for (let index = 1; index <= 9; index++) {
        const dialog = document.createElement('div')
        dialog.setAttribute('role', 'dialog')
        dialog.style.cssText = `position:fixed;top:${index * 5}%;left:5%;width:60%;height:4%;z-index:${10 + index};background:#fff`
        dialog.innerHTML = `<h2>Dialog ${index}</h2>`
        document.body.append(dialog)
      }
    })
    const nine = await observe(page)
    expect(nine.blocking).toHaveLength(8)

    await page.evaluate(() => {
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      dialog.style.cssText = 'position:fixed;inset:0;z-index:100;background:#fff;overflow:auto'
      dialog.innerHTML = '<h2>Forty</h2>' + Array.from({ length: 40 }, (_, index) => `<button type="button">B${index + 1}</button>`).join('')
      document.body.append(dialog)
    })
    const forty = await observe(page)
    expect(forty.blocking[0]?.label).toBe('Forty')
    expect(forty.blocking[0]?.items).toHaveLength(30)
    expect(forty.blocking[0]?.items.map(line).slice(0, 2)).toEqual(['heading 2 "Forty"', '*button "B1"'])
  })
})

test.describe('a WebKit with no Element.checkVisibility, as on iOS 17.0 to 17.3', () => {
  test('observe on product.html works and drops display none elements, and the fallback agrees with the native method', async ({ page }) => {
    await page.addInitScript(() => {
      const view = window as Window & { __native?: unknown }
      view.__native = Element.prototype.checkVisibility
      Reflect.deleteProperty(Element.prototype, 'checkVisibility')
    })
    await open(page, 'product.html')
    await page.evaluate(() => {
      const hidden = document.createElement('button')
      hidden.textContent = 'Hidden offer'
      hidden.style.display = 'none'
      const wrapper = document.createElement('div')
      wrapper.style.display = 'none'
      wrapper.innerHTML = '<button type="button">Buried offer</button>'
      document.querySelector('header')?.append(hidden, wrapper)
    })
    const shown = names(contentItems(await observe(page)))
    expect(shown).toContain('Go back')
    expect(shown).not.toContain('Hidden offer')
    expect(shown).not.toContain('Buried offer')

    const verdicts = await page.evaluate(() => {
      const native = (window as Window & { __native?: unknown }).__native
      if (typeof native !== 'function' || Element.prototype.checkVisibility === native) throw new Error('the page still has the native checkVisibility')
      const stage = document.createElement('div')
      stage.innerHTML = [
        '<button id="shown">Shown</button>',
        '<button id="none" style="display:none">None</button>',
        '<div style="display:none"><button id="inside-none">Inside none</button></div>',
        '<button id="invisible" style="visibility:hidden">Invisible</button>',
        '<button id="clear" style="opacity:0">Clear</button>',
        '<div id="contents" style="display:contents"><span>Contents</span></div>',
        '<span id="empty"></span>',
        '<select><option id="option">One</option></select>',
        '<svg width="10" height="10"><rect id="rect" width="10" height="10"></rect></svg>',
        '<div id="host"><span id="unslotted">Unslotted</span></div>',
      ].join('')
      document.body.append(stage)
      stage.querySelector('#host')?.attachShadow({ mode: 'open' })
      const elements: Array<[string, Element | null]> = [...stage.querySelectorAll('[id]')].map((element) => [element.id, element])
      elements.push(['detached', document.createElement('button')])
      return elements.map(([name, element]) => {
        if (element === null) throw new Error(`no element ${name}`)
        return { name, fallback: element.checkVisibility(), native: Boolean(native.call(element)) }
      })
    })
    expect(verdicts).toHaveLength(12)
    for (const { name, fallback, native } of verdicts) expect(fallback, name).toBe(native)
  })
})

test.describe('shadow-root.html', () => {
  test('the text and the button inside an open shadow root are content, and the button has a ref', async ({ page }) => {
    await open(page, 'shadow-root.html')
    const content = contentItems(await observe(page))
    expect(content.map(line)).toEqual(['heading 1 "Today\'s offers"', 'text "Free delivery on orders above 199"', 'button "Claim offer"'])
    expect(elements(content).find((item) => item.name === 'Claim offer')?.ref).toBeGreaterThan(REF_BASE)
  })

  const TOP_BAR = 'position:fixed;top:0;left:0;right:0;height:48px;z-index:5;background:#fff'
  const SHEET = 'position:fixed;left:0;right:0;bottom:0;height:50%;z-index:5;background:#fff'
  const APP_WALL = '<h2>Get the blinkit app</h2> <button type="button">Continue on web</button>'
  const shadowLayers = [
    { name: 'a location dialog away from each probe point', signal: 'location_prompt', set: true, host: '', shadow: `<div role="dialog" style="${TOP_BAR}">Select your delivery location</div>`, light: '' },
    { name: 'a fixed app wall with no role', signal: 'app_wall', set: true, host: '', shadow: `<div style="${SHEET}">${APP_WALL}</div>`, light: '' },
    { name: 'a fixed app wall with slotted text', signal: 'app_wall', set: true, host: '', shadow: `<div style="${SHEET}"><slot></slot></div>`, light: `<div style="height:100%">${APP_WALL}</div>` },
    { name: 'a fixed host with the app wall text', signal: 'app_wall', set: true, host: SHEET, shadow: APP_WALL, light: '' },
    { name: 'a fixed host with a size choice and an app selector in its shadow style', signal: 'app_wall', set: false, host: SHEET, shadow: '<style>.download-app-banner { display: none }</style><p>Choose a size</p>', light: '' },
  ] as const
  for (const layer of shadowLayers) {
    test(`${layer.name} inside an open shadow root: ${layer.signal} is ${layer.set ? 'set' : 'absent'}`, async ({ page }) => {
      await open(page, 'shadow-root.html')
      await page.evaluate(({ host, shadow, light }) => {
        const element = document.createElement('layer-host')
        element.style.cssText = host
        element.innerHTML = light
        element.attachShadow({ mode: 'open' }).innerHTML = shadow
        document.body.append(element)
      }, layer)
      expect((await observe(page)).signals[layer.signal]).toBe(layer.set ? true : undefined)
    })
  }

  const appWalls = [
    { name: 'a fixed host with the app wall text in its shadow root', host: SHEET, shadow: APP_WALL, light: '' },
    { name: 'a fixed shadow sheet with slotted app wall text', host: '', shadow: `<div style="${SHEET}"><slot></slot></div>`, light: APP_WALL },
    { name: 'a fixed shadow sheet with one slotted wrapper', host: '', shadow: `<div style="${SHEET}"><slot></slot></div>`, light: `<div style="height:100%">${APP_WALL}</div>` },
    { name: 'a fixed sheet whose only child is a wrapper, with no shadow root', host: '', shadow: null, light: `<div style="${SHEET}"><div style="height:100%">${APP_WALL}</div></div>` },
  ] as const
  for (const wall of appWalls) {
    test(`${wall.name} is one app_wall layer with Continue on web`, async ({ page }) => {
      await open(page, 'shadow-root.html')
      await page.evaluate(({ host, shadow, light }) => {
        const element = document.createElement('layer-host')
        element.style.cssText = host
        element.innerHTML = light
        if (shadow !== null) element.attachShadow({ mode: 'open' }).innerHTML = shadow
        document.body.append(element)
      }, wall)
      const parts = await observe(page)
      expect(parts.blocking.map((layer) => [layer.kind, layer.label, names(layer.items)])).toEqual([['app_wall', 'Get the blinkit app', ['Continue on web']]])
    })
  }
})
