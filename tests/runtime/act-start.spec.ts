import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod/v4'
import { ActCall, ActOutcome } from '../../src/agent/runtime/bridge'
import { open, REF_BASE } from './support'

const Starts = z.array(z.strictObject({ id: z.string(), events: z.number() }))

const ActionLog = z.object({ log: z.array(z.string()), adds: z.number() })

async function recordStarts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const starts: { id: string; events: number }[] = []
    Reflect.set(window, '__starts', starts)
    const handler = {
      postMessage(id: string) {
        const state: unknown = Reflect.get(window, '__state')
        const log: unknown = typeof state === 'object' && state !== null ? Reflect.get(state, 'log') : undefined
        starts.push({ id, events: Array.isArray(log) ? log.length : -1 })
      },
    }
    Object.defineProperty(window, 'webkit', { value: { messageHandlers: { kyActStart: handler } }, configurable: true })
  })
}

async function actAt(page: Page, notAfter: number): Promise<ActOutcome> {
  const call = ActCall.parse({ index: 0, action: { type: 'click', selector: '[data-add]' }, ref_base: REF_BASE, start_id: 'call-7', not_after: notAfter })
  return ActOutcome.parse(await page.evaluate((input) => globalThis.__ky.act(input), call))
}

test.describe('the start of an act call', () => {
  test('the act posts its start id to kyActStart once, before the click dispatches any event', async ({ page }) => {
    await recordStarts(page)
    await open(page, 'actions.html')
    const outcome = await actAt(page, Date.now() + 60_000)

    expect(outcome.status).toBe('ok')
    expect(Starts.parse(await page.evaluate((): unknown => Reflect.get(window, '__starts')))).toEqual([{ id: 'call-7', events: 0 }])
    expect(ActionLog.parse(await page.evaluate((): unknown => Reflect.get(window, '__state'))).adds).toBe(1)
  })

  test('an act that starts after not_after runs nothing, posts no start and equals the runtime golden act.late-start.json', async ({ page }) => {
    await recordStarts(page)
    await open(page, 'actions.html')
    const outcome = await actAt(page, Date.now() - 1)

    const golden: unknown = JSON.parse(readFileSync(join(test.info().config.rootDir, '../../modules/agent-browser/golden/runtime/act.late-start.json'), 'utf8'))
    expect(outcome).toEqual(golden)
    expect(outcome).toEqual({ status: 'not_run', reason: 'not_sent', detail: 'late_start' })
    expect(Starts.parse(await page.evaluate((): unknown => Reflect.get(window, '__starts')))).toEqual([])
    const state = ActionLog.parse(await page.evaluate((): unknown => Reflect.get(window, '__state')))
    expect(state.log).toEqual([])
    expect(state.adds).toBe(0)
  })
})
