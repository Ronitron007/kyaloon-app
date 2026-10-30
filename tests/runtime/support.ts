import { test, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { ActCall, ActOutcome, ObserveCall, ObserveParts } from '../../src/agent/runtime/bridge'

export const REF_BASE = 300000
export const RUNTIME = 'src/agent/runtime/.build/runtime.js'

export type Item = ObserveParts['blocking'][number]['items'][number]
export type ElementItem = Extract<Item, { kind: 'element' }>

export async function open(page: Page, file: string): Promise<void> {
  await page.addInitScript({ path: RUNTIME })
  await page.goto(`file://${test.info().config.rootDir}/pages/${file}`)
}

export async function loadEntry(page: Page, entry: string): Promise<void> {
  const result = await build({
    entryPoints: [`${test.info().config.rootDir}/${entry}`],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'safari17',
    logLevel: 'silent',
  })
  const script = result.outputFiles[0]?.text
  if (script === undefined) throw new Error(`esbuild wrote no bundle for ${entry}`)
  await page.addInitScript({ content: script })
}

export async function stubFrames(page: Page): Promise<string[]> {
  const served: string[] = []
  await page.route(
    (url) => url.protocol !== 'file:',
    (route) => {
      served.push(new URL(route.request().url()).origin)
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Frame</title><p>Frame body</p>' })
    },
  )
  return served
}

export async function observe(page: Page, call: Partial<ObserveCall> = {}): Promise<ObserveParts> {
  const input = ObserveCall.parse({ ref_base: REF_BASE, payment_hosts: [], ...call })
  return ObserveParts.parse(await page.evaluate((observeCall) => globalThis.__ky.observe(observeCall), input))
}

export async function act(page: Page, action: Record<string, unknown>): Promise<ActOutcome> {
  const call = ActCall.parse({ index: 0, action, ref_base: REF_BASE, start_id: 'start-1', not_after: Date.now() + 60_000 })
  return ActOutcome.parse(await page.evaluate((input) => globalThis.__ky.act(input), call))
}

export function contentItems(parts: ObserveParts): Item[] {
  return 'items' in parts.content ? parts.content.items : []
}

export function elements(items: Item[]): ElementItem[] {
  return items.filter((item): item is ElementItem => item.kind === 'element')
}

export function refNamed(parts: ObserveParts, name: string): number {
  const item = elements(contentItems(parts)).find((candidate) => candidate.name === name)
  if (item === undefined) throw new Error(`the observation shows no element named ${name}`)
  return item.ref
}

export async function fillCode(page: Page, code: string): Promise<void> {
  await page.evaluate((value) => {
    const fill: unknown = Reflect.get(window, 'fillCode')
    if (typeof fill !== 'function') throw new Error('the page has no fillCode')
    fill(value)
  }, code)
}
