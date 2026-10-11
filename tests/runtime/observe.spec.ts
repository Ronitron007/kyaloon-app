import { expect, test, type Page } from '@playwright/test'
import { ObserveParts, type ObservationItemPart } from '../../src/agent/runtime/bridge'
import { gotoFixture, loadTestBundle, observePage, openFixture } from './helpers'

type ElementItem = Extract<ObservationItemPart, { kind: 'element' }>

const call = { ref_base: 30_000_000, payment_hosts: [] }
const nextBase = 40_000_000

function elements(items: readonly ObservationItemPart[]): ElementItem[] {
  return items.filter((item): item is ElementItem => item.kind === 'element')
}

function allItems(parts: ObserveParts): ObservationItemPart[] {
  return [...parts.blocking.flatMap((layer) => layer.items), ...('items' in parts.content ? parts.content.items : [])]
}

function contentItems(parts: ObserveParts): ObservationItemPart[] {
  if (!('items' in parts.content)) throw new Error('the content is unavailable')
  return parts.content.items
}

function refs(parts: ObserveParts): number[] {
  return elements(allItems(parts)).map((item) => item.ref)
}

function texts(items: readonly ObservationItemPart[]): string[] {
  return items.map((item) => (item.kind === 'element' ? item.name : item.text))
}

function summary(items: readonly ObservationItemPart[]): string[] {
  return items.map((item) => (item.kind === 'element' ? `${item.role} ${item.name}` : `${item.kind} ${item.text}`))
}

function named(items: readonly ObservationItemPart[], name: string): ElementItem | undefined {
  return elements(items).find((item) => item.name === name)
}

function addButton(page: Page, name: string, place: 'after-h1' | 'top'): Promise<void> {
  return page.evaluate(
    ([text, where]) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = text
      if (where === 'top') document.body.prepend(button)
      else document.querySelector('h1')?.after(button)
    },
    [name, place] as const,
  )
}

async function countMutationsDuringObserves(page: Page): Promise<{ results: unknown[]; during: number; control: number }> {
  return page.evaluate(async (input) => {
    let count = 0
    const observer = new MutationObserver((records) => {
      count += records.length
    })
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
    const results = [0, 1, 2].map(() => globalThis.__ky?.observe(input))
    await new Promise((resolve) => setTimeout(resolve, 50))
    const during = count + observer.takeRecords().length
    document.body.dataset.control = 'on'
    await new Promise((resolve) => setTimeout(resolve, 50))
    const control = count + observer.takeRecords().length - during
    observer.disconnect()
    return { results, during, control }
  }, call)
}

test.describe('observe', () => {
  test('an app-download dialog is an app_wall layer with its Continue on web control, and nothing under it is content', async ({ page }) => {
    await openFixture(page, 'app-wall')
    const parts = await observePage(page, call)
    const wall = parts.blocking[0]
    expect(wall?.kind).toBe('app_wall')
    expect(wall?.label).toBe('Get the blinkit app')
    const proceed = elements(wall?.items ?? []).filter((item) => item.name === 'Continue on web')
    expect(proceed).toHaveLength(1)
    expect(proceed[0]?.ref).toBeGreaterThan(call.ref_base)
    const content = texts(contentItems(parts))
    expect(content).toContain('ADD')
    expect(content).toContain('Price drops at midnight')
    const underWall = await page.evaluate(() => [...document.querySelectorAll('[data-under-wall]')].map((node) => node.textContent ?? ''))
    expect(underWall).toHaveLength(3)
    for (const text of underWall) expect(content).not.toContain(text)
  })

  test('refs carry the first document base, stay the same, and mark only new elements fresh', async ({ page }) => {
    await openFixture(page, 'product')
    const first = await observePage(page, call)
    const second = await observePage(page, call)
    expect(refs(first).length).toBeGreaterThan(5)
    for (const ref of refs(first)) expect(ref).toBeGreaterThan(call.ref_base)
    expect(refs(second)).toEqual(refs(first))
    expect(elements(allItems(first)).filter((item) => item.fresh)).toEqual([])
    expect(elements(allItems(second)).filter((item) => item.fresh)).toEqual([])

    await addButton(page, 'Added later', 'after-h1')
    const third = await observePage(page, call)
    expect(elements(allItems(third)).filter((item) => item.fresh).map((item) => item.name)).toEqual(['Added later'])
    const added = named(contentItems(third), 'Added later')
    expect(added?.ref).toBeGreaterThan(Math.max(...refs(first)))

    await addButton(page, 'Added after a new base', 'after-h1')
    const fourth = await observePage(page, { ...call, ref_base: nextBase })
    for (const ref of refs(fourth)) {
      expect(ref).toBeGreaterThan(call.ref_base)
      expect(ref).toBeLessThan(nextBase)
    }
    expect(elements(allItems(fourth)).filter((item) => item.fresh).map((item) => item.name)).toEqual(['Added after a new base'])
    expect(refs(fourth).filter((ref) => !refs(third).includes(ref))).toEqual([named(contentItems(fourth), 'Added after a new base')?.ref])
  })

  test('a page with 3,000 elements and about 40 in view uses a number only for each element it shows', async ({ page }) => {
    await openFixture(page, 'many')
    expect(await page.evaluate(() => document.querySelectorAll('button').length)).toBe(3000)
    const first = await observePage(page, call)
    const shown = refs(first)
    expect(shown.length).toBeGreaterThanOrEqual(30)
    expect(shown.length).toBeLessThanOrEqual(50)
    expect(shown).toEqual(shown.map((_, index) => call.ref_base + index + 1))

    await addButton(page, 'Added at the top', 'top')
    const second = await observePage(page, call)
    expect(named(contentItems(second), 'Added at the top')?.ref).toBe(call.ref_base + shown.length + 1)
  })

  test('a registry near the end of its window shows new elements as text items and does not throw', async ({ page }) => {
    await loadTestBundle(page, 'entries/near-full.ts')
    await gotoFixture(page, 'product')
    const parts = ObserveParts.parse(await page.evaluate((input) => globalThis.__kyNearFull?.observe(input), call))
    const content = contentItems(parts)
    expect(elements(content).map((item) => [item.name, item.ref])).toEqual([
      ['blinkit', call.ref_base + 9_999_998],
      ['Search', call.ref_base + 9_999_999],
    ])
    expect(content).toContainEqual({ kind: 'text', text: 'ADD' })
    expect(content).toContainEqual({ kind: 'text', text: 'View cart' })
  })

  test('three observes make no change to the page DOM', async ({ page }) => {
    await openFixture(page, 'product')
    const { results, during, control } = await countMutationsDuringObserves(page)
    expect(results).toHaveLength(3)
    for (const result of results) expect(contentItems(ObserveParts.parse(result)).length).toBeGreaterThan(5)
    expect(during).toBe(0)
    expect(control).toBe(1)
  })

  test('layer kinds follow the place and the size of the layer, and no layer root is an item', async ({ page }) => {
    await openFixture(page, 'layers', '#kinds')
    const parts = await observePage(page, call)
    const kinds = Object.fromEntries(parts.blocking.map((layer) => [layer.label, layer.kind]))
    expect(kinds).toEqual({ 'Your cart': 'bottom_sheet', 'Offer strip': 'banner', 'Pick a size': 'modal' })
    expect(parts.blocking.map((layer) => layer.label)).toEqual(['Pick a size', 'Your cart', 'Offer strip'])
    const sheet = parts.blocking.find((layer) => layer.label === 'Your cart')
    expect(sheet?.covers).toBeGreaterThanOrEqual(39)
    expect(sheet?.covers).toBeLessThanOrEqual(41)
    expect(named(contentItems(parts), 'Checkout')).toBeUndefined()
    expect(texts(contentItems(parts))).toContain('Page content behind the layers.')
    expect(Object.fromEntries(parts.blocking.map((layer) => [layer.label, summary(layer.items)]))).toEqual({
      'Pick a size': ['button 500 g', 'button 1 kg'],
      'Your cart': ['heading Your cart', 'button Checkout'],
      'Offer strip': ['text Free delivery today', 'button Close offer'],
    })
  })

  test('a text-only dialog strip at the bottom under 20 % is a banner, and its text is a text item, not an element', async ({ page }) => {
    await openFixture(page, 'layers', '#bottom-strip')
    const parts = await observePage(page, call)
    expect(parts.blocking.map((layer) => [layer.label, layer.kind])).toEqual([['Cookie note', 'banner']])
    expect(parts.blocking[0]?.covers).toBeLessThan(20)
    expect(parts.blocking[0]?.items).toEqual([{ kind: 'text', text: 'We use cookies to keep you signed in.' }])
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.bottom-strip') ?? document.body).cursor)).toBe('pointer')
  })

  test('a Hindi app-download phrase and a Hindi continue-on-web phrase each make an app_wall', async ({ page }) => {
    await openFixture(page, 'layers', '#hindi')
    const parts = await observePage(page, call)
    expect(Object.fromEntries(parts.blocking.map((layer) => [layer.label, layer.kind]))).toEqual({ 'ब्लिंकिट ऐप': 'app_wall', 'ब्राउज़र': 'app_wall' })
  })

  test('blocking keeps at most 8 layers', async ({ page }) => {
    await openFixture(page, 'layers', '#nine')
    const parts = await observePage(page, call)
    expect(parts.blocking).toHaveLength(8)
    expect(parts.blocking[0]?.label).toBe('Notice 9')
  })

  test('a layer keeps at most 30 items', async ({ page }) => {
    await openFixture(page, 'layers', '#forty')
    const parts = await observePage(page, call)
    expect(parts.blocking).toHaveLength(1)
    expect(parts.blocking[0]?.items).toHaveLength(30)
    expect(texts(parts.blocking[0]?.items ?? []).slice(0, 2)).toEqual(['Slot 1', 'Slot 2'])
  })

  test('a layer item under a higher layer is hidden by the hit test', async ({ page }) => {
    await openFixture(page, 'layers', '#stacked')
    const parts = await observePage(page, call)
    expect(parts.blocking.map((layer) => layer.label)).toEqual(['Coupon box', 'Cart sheet'])
    expect(texts(parts.blocking[1]?.items ?? [])).toEqual(['Sheet top button'])
    expect(await page.evaluate(() => (document.querySelector('.sheet-low')?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY) < window.innerHeight)).toBe(true)
  })

  test('a page root that a scroll lock pins is no layer, and the backdrop hides its items', async ({ page }) => {
    await openFixture(page, 'layers', '#locked')
    const parts = await observePage(page, call)
    expect(parts.blocking.map((layer) => [layer.label, layer.kind, layer.covers])).toEqual([
      ['Sign in', 'bottom_sheet', 45],
      ['', 'modal', 100],
    ])
    expect(texts(parts.blocking[0]?.items ?? [])).toEqual(['Not now'])
    expect(contentItems(parts)).toEqual([])
  })

  for (const hash of ['#page-dialog', '#page-modal']) {
    test(`a fixed element over half of the page stays a layer with ${hash.slice(1)}`, async ({ page }) => {
      await openFixture(page, 'layers', hash)
      const parts = await observePage(page, call)
      expect(parts.blocking.map((layer) => [layer.label, layer.covers])).toEqual([['Full page dialog', 100]])
      expect(summary(elements(parts.blocking[0]?.items ?? []))).toEqual(['button Inside the full page dialog'])
      expect(contentItems(parts)).toEqual([])
    })
  }

  test('a button under a fixed header is not content, fixed bars carry pos, and a feed with a ref is generic', async ({ page }) => {
    await openFixture(page, 'product')
    const parts = await observePage(page, call)
    const content = contentItems(parts)
    expect(parts.blocking).toEqual([])
    expect(named(content, 'Tucked under the header')).toBeUndefined()
    expect(named(content, 'Search')?.attrs.pos).toBe('sticky_top')
    expect(named(content, 'View cart')?.attrs.pos).toBe('sticky_bottom')
    expect(named(content, 'ADD')?.role).toBe('generic')
    expect(named(content, 'ADD')?.attrs.pos).toBeUndefined()
    expect(named(content, 'Deals for you')?.role).toBe('generic')
    expect(content).toContainEqual({ kind: 'heading', level: 1, text: 'Tata Sampann Unpolished Toor Dal 1 kg' })
    expect(content).toContainEqual({ kind: 'img', text: 'Toor dal pouch, front side' })
    expect(content).toContainEqual({ kind: 'text', text: '1 kg' })
    const size = named(content, 'Pack size')
    expect(size?.role).toBe('combobox')
    expect(size?.attrs.options).toBe(3)
    expect(size?.options).toEqual([
      { text: '500 g', selected: false },
      { text: '1 kg', selected: true },
      { text: '2 kg', selected: false },
    ])
  })

  test('a node without pointer events skips the hit test, and a clickable heading stays a heading', async ({ page }) => {
    await openFixture(page, 'product')
    const content = contentItems(await observePage(page, call))
    expect(content).toContainEqual({ kind: 'text', text: 'Tucked note' })
    expect(content).toContainEqual({ kind: 'heading', level: 3, text: "Today's deals" })
    expect(named(content, "Today's deals")).toBeUndefined()
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.deals-title') ?? document.body).cursor)).toBe('pointer')
  })

  test('offscreen counts and landmarks at the top, and the screen index after a scroll of one viewport', async ({ page }) => {
    await openFixture(page, 'product')
    const top = await observePage(page, call)
    expect(top.offscreen?.above).toBe(0)
    expect(top.offscreen?.below).toBeGreaterThan(0)
    const headingsBelow = await page.evaluate(() =>
      [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter((node) => node.getBoundingClientRect().top >= window.innerHeight).map((node) => node.textContent ?? ''),
    )
    expect(headingsBelow.length).toBeGreaterThan(5)
    expect(top.offscreen?.landmarks_below).toEqual(headingsBelow.slice(0, 5))
    const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    expect(top.view).toMatchObject({ screen: 1, ...viewport, scrolled: 0 })
    expect(top.view?.screens).toBeGreaterThan(3)

    await page.evaluate(() => window.scrollTo(0, window.innerHeight))
    const next = await observePage(page, call)
    expect(next.view?.screen).toBe(2)
    expect(next.view?.scrolled).toBeGreaterThan(0)
    expect(next.offscreen?.above).toBeGreaterThan(0)
    expect(elements(contentItems(next)).filter((item) => item.fresh)).toEqual([])
  })

  test('text far below the fold in a long box counts as offscreen, not as content', async ({ page }) => {
    await openFixture(page, 'long-text')
    const box = await page.evaluate(() => {
      const rect = document.querySelector('.long')?.getBoundingClientRect()
      return { top: rect?.top ?? Number.POSITIVE_INFINITY, bottom: rect?.bottom ?? 0, viewport: window.innerHeight }
    })
    expect(box.top).toBeLessThan(box.viewport)
    expect(box.bottom).toBeGreaterThan(box.viewport + 2000)

    const top = await observePage(page, call)
    expect(texts(contentItems(top))).toEqual(['Text at the top of the long box', 'A tall paragraph that starts in view.'])
    expect(top.offscreen).toEqual({ above: 0, below: 1 })

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const end = await observePage(page, call)
    expect(texts(contentItems(end))).toEqual(['A tall paragraph that starts in view.', 'Text far below the fold'])
    expect(end.offscreen).toEqual({ above: 1, below: 0 })
  })

  test('labels are cut at 120 units with an ellipsis, and < becomes ‹', async ({ page }) => {
    await openFixture(page, 'product')
    const parts = await observePage(page, call)
    const titleLength = await page.evaluate(() => document.querySelector('.title-link')?.textContent?.length)
    expect(titleLength).toBe(200)
    const link = elements(contentItems(parts)).find((item) => item.role === 'link' && item.name.startsWith('Tata Sampann Unpolished Toor Dal, rich'))
    expect(link?.name.length).toBeLessThanOrEqual(120)
    expect(link?.name.endsWith('…')).toBe(true)
    expect(named(contentItems(parts), 'Size ‹1 kg')?.role).toBe('button')
    for (const text of texts(allItems(parts))) expect(text).not.toContain('<')
  })

  test('a document without a body has its content unavailable while loading', async ({ page }) => {
    await openFixture(page, 'product')
    const parts = await page.evaluate((input) => {
      const body = document.body
      body.remove()
      const result = globalThis.__ky?.observe(input)
      document.documentElement.append(body)
      return result
    }, call)
    expect(parts?.content).toEqual({ unavailable: 'loading' })
    expect(parts?.blocking).toEqual([])
    expect(parts?.view).toBeUndefined()
  })
})
