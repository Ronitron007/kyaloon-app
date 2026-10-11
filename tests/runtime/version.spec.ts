import { expect, test } from '@playwright/test'
import { RUNTIME } from './support'

test('the runtime script sets __ky.version to 1', async ({ page }) => {
  await page.addInitScript({ path: RUNTIME })
  await page.goto('about:blank')
  expect(await page.evaluate(() => globalThis.__ky?.version)).toBe(1)
})
