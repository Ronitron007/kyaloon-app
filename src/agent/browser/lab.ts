// Node 12: request builders for the developer screen (app/(dev)/browser-lab.tsx).
// Development builds only. The lab task is a copy of the node 06 fixture `nat-context`
// with the page URL as its one target.
import { CONTRACT_MAJOR, CONTRACT_NAME, parseContract } from '../agent-contracts'
import type { NativeTaskContext, StepRequest } from '../agent-contracts'

/** A well-formed hash. The native layer does not check it in phase A. */
export const LAB_CONTRACT_HASH = `sha256:${'0'.repeat(64)}`

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** A task id in the node 06 format: `task_`, one of 0-7, then 25 Crockford base32 characters. */
export function labTaskId(random: () => number): string {
  const pick = (alphabet: string) => alphabet[Math.floor(random() * alphabet.length) % alphabet.length]
  let id = `task_${pick('01234567')}`
  for (let i = 0; i < 25; i += 1) id += pick(CROCKFORD)
  return id
}

/** One lab task for an https page, or null for any other URL. */
export function buildLabContext(pageUrl: string, ids: { taskId: string; executorId: string }): NativeTaskContext | null {
  let url: URL
  try {
    url = new URL(pageUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname === '') return null
  return {
    task_id: ids.taskId,
    contracts: { name: CONTRACT_NAME, major: CONTRACT_MAJOR, hash: LAB_CONTRACT_HASH },
    executor_id: ids.executorId,
    spec: {
      task_id: ids.taskId,
      created_at: '2026-10-05T00:00:00Z',
      identity: { brand: 'Lab', name: 'Lab item', form: 'powder', strengthPerServing: 24, strengthUnit: 'g', packQuantity: 907, packUnit: 'g', asin: 'B0EXAMPLE1' },
      targets: [
        {
          targetId: 't1',
          marketplace: 'example',
          domain: url.hostname,
          url: url.href,
          entry: 'pdp',
          expectedPriceInr: 2499,
          priceSource: 'live',
          observedAt: '2026-10-05T00:00:00Z',
          packMatch: 'same_pack',
          availability: 'in_stock',
          affiliateDecorated: false,
          policyMode: 'agent',
          scopeHosts: [url.hostname],
        },
      ],
      caps: { quantity: 1, max_unit_price_inr: 2873.85, max_total_inr: 5000, max_steps: 40, max_active_minutes: 15, max_cost_usd: 0.6 },
    },
    settings: { max_total_inr: 3000, auto_pick_address: false, auto_apply_coupon: false },
  }
}

/** The actions text box of the lab screen: a JSON array of 1 to 4 actions, checked as one StepRequest. */
export function parseLabStep(
  text: string,
  ids: { taskId: string; toolUseId: string },
): { ok: true; request: StepRequest } | { ok: false; error: string } {
  let actions: unknown
  try {
    actions = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not JSON' }
  }
  const parsed = parseContract('StepRequest', { task_id: ids.taskId, tool_use_id: ids.toolUseId, actions, deadline_ms: 30000 })
  if (!parsed.ok) return { ok: false, error: parsed.errors.map((error) => `${error.path} ${error.code}`).join(', ') }
  return { ok: true, request: parsed.value }
}
