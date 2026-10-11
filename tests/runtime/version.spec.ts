import { expect, test } from '@playwright/test'
import { loadRuntime } from './helpers'

test('the runtime reports version 1', async ({ page }) => {
  await loadRuntime(page)
  await page.goto('about:blank')
  expect(await page.evaluate(() => globalThis.__ky?.version)).toBe(1)
})
