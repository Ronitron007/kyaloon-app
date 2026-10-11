import { test, type Page } from '@playwright/test'
import { ObserveParts, type ObserveCall } from '../../src/agent/runtime/bridge'

export const FIXTURE_ORIGIN = 'https://shop.kyaloon.test'

function testDir(): string {
  return test.info().project.testDir
}

export async function loadRuntime(page: Page): Promise<void> {
  await page.addInitScript({ path: `${testDir()}/../../src/agent/runtime/.build/runtime.js` })
}

export async function openFixture(page: Page, name: string, hash = ''): Promise<void> {
  const path = `/${name}.html`
  await loadRuntime(page)
  await page.route(`${FIXTURE_ORIGIN}/**`, (route) =>
    new URL(route.request().url()).pathname === path ? route.fulfill({ path: `${testDir()}/pages${path}` }) : route.fulfill({ status: 404 }),
  )
  await page.goto(`${FIXTURE_ORIGIN}${path}${hash}`)
}

export async function observePage(page: Page, call: ObserveCall): Promise<ObserveParts> {
  const parts = await page.evaluate((input) => {
    const runtime = globalThis.__ky
    if (runtime === undefined) throw new Error('the runtime is not loaded')
    return runtime.observe(input)
  }, call)
  return ObserveParts.parse(parts)
}
