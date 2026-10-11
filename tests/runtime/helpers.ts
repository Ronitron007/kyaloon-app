import { test, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { runtimeBundleOptions } from '../../scripts/agent-runtime-bundle.mjs'
import { ActOutcome, LocateOutcome, ObserveParts, type ActCall, type LocateCall, type ObserveCall } from '../../src/agent/runtime/bridge'

export const FIXTURE_ORIGIN = 'https://shop.kyaloon.test'

function testDir(): string {
  return test.info().project.testDir
}

export async function loadRuntime(page: Page): Promise<void> {
  await page.addInitScript({ path: `${testDir()}/../../src/agent/runtime/.build/runtime.js` })
}

export async function loadTestBundle(page: Page, entry: string): Promise<void> {
  const result = await build({ ...runtimeBundleOptions, entryPoints: [`${testDir()}/${entry}`], write: false, logLevel: 'silent' })
  const script = result.outputFiles[0]?.text
  if (script === undefined) throw new Error(`esbuild wrote no bundle for ${entry}`)
  await page.addInitScript({ content: script })
}

// A fixture page can load the files under pages/vendor/, for example the React 18 build of react-input.html.
export async function gotoFixture(page: Page, name: string, hash = ''): Promise<void> {
  const path = `/${name}.html`
  await page.route(`${FIXTURE_ORIGIN}/**`, (route) => {
    const pathname = new URL(route.request().url()).pathname
    return pathname === path || pathname.startsWith('/vendor/') ? route.fulfill({ path: `${testDir()}/pages${pathname}` }) : route.fulfill({ status: 404 })
  })
  await page.goto(`${FIXTURE_ORIGIN}${path}${hash}`)
}

export async function routeStub(page: Page, origin: string, stub = 'frame.html'): Promise<void> {
  await page.route(`${origin}/**`, (route) => route.fulfill({ path: `${testDir()}/pages/stubs/${stub}` }))
}

export async function openFixture(page: Page, name: string, hash = ''): Promise<void> {
  await loadRuntime(page)
  await gotoFixture(page, name, hash)
}

export async function observePage(page: Page, call: ObserveCall): Promise<ObserveParts> {
  const parts = await page.evaluate((input) => {
    const runtime = globalThis.__ky
    if (runtime === undefined) throw new Error('the runtime is not loaded')
    return runtime.observe(input)
  }, call)
  return ObserveParts.parse(parts)
}

export async function actPage(page: Page, call: ActCall): Promise<ActOutcome> {
  const outcome = await page.evaluate((input) => {
    const runtime = globalThis.__ky
    if (runtime === undefined) throw new Error('the runtime is not loaded')
    return runtime.act(input)
  }, call)
  return ActOutcome.parse(outcome)
}

export async function locatePage(page: Page, call: LocateCall): Promise<LocateOutcome> {
  const outcome = await page.evaluate((input) => {
    const runtime = globalThis.__ky
    if (runtime === undefined) throw new Error('the runtime is not loaded')
    return runtime.locate(input)
  }, call)
  return LocateOutcome.parse(outcome)
}
