import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { KeyStore } from '../../agent/browser/dataStore'
import {
  BUYING_AGENT_NOTICE,
  CONTACT_EMAIL,
  MODEL_PROVIDER,
  NOTICE_SHA256,
  OWNER_VALUES,
  OWNER_VALUE_MARKER,
  canonicalNoticeJson,
  consentKey,
  consentStoreOf,
  isCurrentGrant,
  noticeBlocks,
  noticeReady,
  type NoticeBlock,
} from './consent-notice'

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function allText(blocks: readonly NoticeBlock[]): string {
  return blocks.map((block) => (block.kind === 'list' ? [block.heading, ...block.items].join('\n') : block.text)).join('\n')
}

function memoryKeys(): KeyStore & { readonly items: Map<string, string> } {
  const items = new Map<string, string>()
  return {
    items,
    getItemAsync: async (key) => items.get(key) ?? null,
    setItemAsync: async (key, value) => {
      items.set(key, value)
    },
  }
}

const GRANT = { purpose: 'buying_agent', version: '1.0', sha256: NOTICE_SHA256, granted_at: 1_760_000_000_000 }

describe('the buying agent notice 1.0 (N22-D2, N22-D21, N22-D47)', () => {
  it('NOTICE_SHA256 is the SHA-256 of canonicalNoticeJson(blocks)', () => {
    expect(sha256(canonicalNoticeJson(BUYING_AGENT_NOTICE.blocks))).toBe(NOTICE_SHA256)
    expect(NOTICE_SHA256).toMatch(/^[0-9a-f]{64}$/)
    expect(BUYING_AGENT_NOTICE.sha256).toBe(NOTICE_SHA256)
  })

  it('an owner value changes the canonical text, so the hash changes with it', () => {
    const filled = noticeBlocks({ providerRetention: '30 days', privacyPolicyUrl: 'https://kyaloon.com/privacy' })
    expect(sha256(canonicalNoticeJson(filled))).not.toBe(NOTICE_SHA256)
    expect(allText(filled)).toContain(`${MODEL_PROVIDER} keeps page text for 30 days.`)
    expect(allText(filled)).not.toContain(OWNER_VALUE_MARKER)
  })

  it('canonicalNoticeJson orders object keys, so the hash does not depend on the key order of a block', () => {
    const reordered: readonly NoticeBlock[] = BUYING_AGENT_NOTICE.blocks.map((block) =>
      block.kind === 'list' ? { items: block.items, heading: block.heading, kind: block.kind } : { text: block.text, kind: block.kind },
    )
    expect(canonicalNoticeJson(reordered)).toBe(canonicalNoticeJson(BUYING_AGENT_NOTICE.blocks))
  })

  it('the blocks keep the node 08 headings, the item counts, the title and the 18+ note', () => {
    const blocks = BUYING_AGENT_NOTICE.blocks
    expect(blocks.map((block) => block.kind)).toEqual(['title', 'paragraph', 'list', 'list', 'paragraph', 'list', 'paragraph', 'list', 'list', 'note'])
    expect(blocks[0]).toEqual({ kind: 'title', text: 'Let Kyaloon shop for you' })
    expect(blocks.flatMap((block) => (block.kind === 'list' ? [[block.heading, block.items.length]] : []))).toEqual([
      ['What the agent uses, and why', 7],
      ['What Kyaloon never gets', 3],
      ['Who gets this data', 6],
      ['How long we keep it', 5],
      ['Your choices', 4],
    ])
    expect(blocks.at(-1)).toEqual({ kind: 'note', text: 'You must be 18 or older to use the agent.' })
    expect(BUYING_AGENT_NOTICE).toMatchObject({ purpose: 'buying_agent', version: '1.0', locale: 'en', links: { contact_email: 'support@kyaloon.com' } })
  })

  it('the blocks name Cloudflare Workers AI and support@kyaloon.com, and hold no MODEL_PROVIDER or PROVIDER_RETENTION token', () => {
    const text = allText(BUYING_AGENT_NOTICE.blocks)
    expect([MODEL_PROVIDER, CONTACT_EMAIL]).toEqual(['Cloudflare Workers AI', 'support@kyaloon.com'])
    expect(text).toContain('Cloudflare Workers AI runs the AI model. It reads the store pages and your saved details.')
    expect(text).toContain('Ask for a copy of your data, or ask us to correct or delete it: support@kyaloon.com.')
    expect(text).not.toMatch(/MODEL_PROVIDER|PROVIDER_RETENTION/)
  })

  it('with OWNER_VALUES null, the retention line holds OWNER_VALUE_MARKER', () => {
    expect(OWNER_VALUES).toEqual({ providerRetention: null, privacyPolicyUrl: null })
    const retention = BUYING_AGENT_NOTICE.blocks.find((block) => block.kind === 'list' && block.heading === 'How long we keep it')
    expect(retention?.kind === 'list' ? retention.items.at(-1) : null).toBe(`Cloudflare Workers AI keeps page text for ${OWNER_VALUE_MARKER}.`)
    expect(BUYING_AGENT_NOTICE.links.privacy_policy_url).toBeNull()
  })

  it('noticeReady is false in Release with a null value, and true in Debug', () => {
    const both = { providerRetention: '30 days', privacyPolicyUrl: 'https://kyaloon.com/privacy' }
    expect([
      noticeReady(OWNER_VALUES, false),
      noticeReady({ ...both, providerRetention: null }, false),
      noticeReady({ ...both, privacyPolicyUrl: null }, false),
      noticeReady(both, false),
      noticeReady(OWNER_VALUES, true),
      noticeReady(both, true),
    ]).toEqual([false, false, false, true, true, true])
  })
})

describe('the phone grant store (N22-D50)', () => {
  it('isCurrentGrant refuses a wrong purpose, version or hash, bad JSON and null', () => {
    expect(isCurrentGrant(JSON.stringify(GRANT))).toBe(true)
    expect([
      isCurrentGrant(JSON.stringify({ ...GRANT, purpose: 'ai_chat' })),
      isCurrentGrant(JSON.stringify({ ...GRANT, version: '2.0' })),
      isCurrentGrant(JSON.stringify({ ...GRANT, sha256: '0'.repeat(64) })),
      isCurrentGrant(JSON.stringify({ purpose: 'buying_agent', version: '1.0' })),
      isCurrentGrant('{"purpose":'),
      isCurrentGrant('null'),
      isCurrentGrant('"buying_agent"'),
      isCurrentGrant(null),
    ]).toEqual([false, false, false, false, false, false, false, false])
  })

  it('consentKey names the purpose and the user, and is null for an unsafe user ID', () => {
    expect(consentKey('user-1')).toBe('agent_consent.buying_agent.user-1')
    expect([consentKey('../x'), consentKey(''), consentKey('a b')]).toEqual([null, null, null])
  })

  it('consentStoreOf saves and loads per user, and a save for an unsafe user ID throws, so no Start runs on a grant that was never stored (A1)', async () => {
    const keys = memoryKeys()
    const store = consentStoreOf(keys)
    expect(await store.load('user-1')).toBe(false)
    await store.save('user-1', 1_760_000_000_000)
    expect([await store.load('user-1'), await store.load('user-2')]).toEqual([true, false])
    expect(JSON.parse(keys.items.get('agent_consent.buying_agent.user-1') ?? 'null')).toEqual(GRANT)
    await expect(store.save('../user-2', 1)).rejects.toThrow('no consent key')
    expect(await store.load('../user-2')).toBe(false)
    expect([...keys.items.keys()]).toEqual(['agent_consent.buying_agent.user-1'])
  })

  it('a stored grant of another notice loads as absent', async () => {
    const keys = memoryKeys()
    keys.items.set('agent_consent.buying_agent.user-1', JSON.stringify({ ...GRANT, sha256: 'f'.repeat(64) }))
    expect(await consentStoreOf(keys).load('user-1')).toBe(false)
  })
})
