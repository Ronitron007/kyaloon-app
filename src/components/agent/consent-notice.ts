import { canonicalJson, parseContract } from '../../agent/agent-contracts'
import { userDataStoreKey, type KeyStore } from '../../agent/browser/dataStore'

export type NoticeBlock =
  | { readonly kind: 'title'; readonly text: string }
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'list'; readonly heading: string; readonly items: readonly string[] }
  | { readonly kind: 'note'; readonly text: string }

export interface OwnerValues {
  readonly providerRetention: string | null
  readonly privacyPolicyUrl: string | null
}

export const OWNER_VALUES: OwnerValues = { providerRetention: null, privacyPolicyUrl: null }
export const OWNER_VALUE_MARKER = '[owner value missing]'
export const MODEL_PROVIDER = 'Cloudflare Workers AI'
export const CONTACT_EMAIL = 'support@kyaloon.com'

export function noticeBlocks(values: OwnerValues): readonly NoticeBlock[] {
  const retention = values.providerRetention ?? OWNER_VALUE_MARKER
  return [
    { kind: 'title', text: 'Let Kyaloon shop for you' },
    {
      kind: 'paragraph',
      text: "Kyaloon can open a store's website in this app, add the product you chose to your cart, and fill in checkout for you. You check the order and tap Pay yourself. Kyaloon never pays for you.",
    },
    {
      kind: 'list',
      heading: 'What the agent uses, and why',
      items: [
        "Your saved details: your name, phone number, email, and delivery addresses with their map pins. The agent types them into the store's checkout form.",
        'The store pages that the agent works on. They can show your name, address, and phone number. Our AI reads them to find your product and to fill in checkout.',
        'Sometimes a picture of the page, with private fields hidden.',
        'The product, pack, price, and what is in your cart.',
        'Your map pin, to check which quick-delivery stores deliver to you.',
        'A record of each step, with the store pages. We use it to fix problems and to test and improve the agent.',
        'Your order details after you pay: the store, order number, items, total, and the text of the confirmation page. We use them to show your orders, to help you if something goes wrong, and to check store commissions.',
      ],
    },
    {
      kind: 'list',
      heading: 'What Kyaloon never gets',
      items: ['Your store passwords and OTPs.', 'Your card number, expiry date, CVV, UPI PIN, and UPI ID.', 'Your PAN and Aadhaar numbers.'],
    },
    {
      kind: 'paragraph',
      text: 'You type these yourself when the store asks for them. Our AI never sees them. Your store logins stay on your phone, and Kyaloon never saves a payment method.',
    },
    {
      kind: 'list',
      heading: 'Who gets this data',
      items: [
        'Cloudflare runs our servers and the agent.',
        `${MODEL_PROVIDER} runs the AI model. It reads the store pages and your saved details.`,
        'TypeSafe checks each step against what you asked for. It sees the step, the product, and short button labels. It also sees a detail that a step types, such as your address. It does not see the whole page.',
        'Supabase and Railway store and move our data.',
        'The store gets your checkout details and uses them under its own privacy policy.',
        'When we check stock, Blinkit and Zepto get your map pin, without your name, through a proxy company.',
      ],
    },
    { kind: 'paragraph', text: 'These companies can process data outside India, for example in Singapore or the US.' },
    {
      kind: 'list',
      heading: 'How long we keep it',
      items: [
        'Your saved details: until you delete them.',
        'Step records: 90 days during the beta, then 1 year.',
        'A short log of each step, with no page text: 1 year, because the law asks for it.',
        'Order records: until you delete them or turn off the agent.',
        `${MODEL_PROVIDER} keeps page text for ${retention}.`,
      ],
    },
    {
      kind: 'list',
      heading: 'Your choices',
      items: [
        'Change or delete your saved details at any time in Settings → Your details.',
        'Turn off the agent at any time in Settings → Privacy. It stops at once. We delete your agent data within 30 days, except what the law makes us keep.',
        `Ask for a copy of your data, or ask us to correct or delete it: ${CONTACT_EMAIL}.`,
        'If we do not solve a problem, you can complain to the Data Protection Board of India.',
      ],
    },
    { kind: 'note', text: 'You must be 18 or older to use the agent.' },
  ]
}

export interface BuyingAgentNotice {
  readonly purpose: 'buying_agent'
  readonly version: '1.0'
  readonly locale: 'en'
  readonly sha256: string
  readonly blocks: readonly NoticeBlock[]
  readonly links: { readonly privacy_policy_url: string | null; readonly contact_email: string }
}

export const NOTICE_SHA256 = '5f4ab7e79168cee82f93b73c059e3e872131d385db5e5380911a8487f2f6a94c'

export const BUYING_AGENT_NOTICE: BuyingAgentNotice = {
  purpose: 'buying_agent',
  version: '1.0',
  locale: 'en',
  sha256: NOTICE_SHA256,
  blocks: noticeBlocks(OWNER_VALUES),
  links: { privacy_policy_url: OWNER_VALUES.privacyPolicyUrl, contact_email: CONTACT_EMAIL },
}

export function canonicalNoticeJson(blocks: readonly NoticeBlock[]): string {
  const json = parseContract('JsonValue', JSON.parse(JSON.stringify(blocks)))
  if (!json.ok) throw new Error('the notice blocks are not JSON')
  return canonicalJson(json.value)
}

export function noticeReady(values: OwnerValues, debug: boolean): boolean {
  return debug || (values.providerRetention !== null && values.privacyPolicyUrl !== null)
}

export interface ConsentStore {
  load(userId: string): Promise<boolean>
  save(userId: string, at: number): Promise<void>
}

const CONSENT_KEY_PREFIX = 'agent_consent.buying_agent.'

export function consentKey(userId: string): string | null {
  return userDataStoreKey(userId) === null ? null : `${CONSENT_KEY_PREFIX}${userId}`
}

export function isCurrentGrant(stored: string | null): boolean {
  if (stored === null) return false
  let record: unknown
  try {
    record = JSON.parse(stored)
  } catch {
    return false
  }
  if (typeof record !== 'object' || record === null) return false
  return (
    Reflect.get(record, 'purpose') === BUYING_AGENT_NOTICE.purpose &&
    Reflect.get(record, 'version') === BUYING_AGENT_NOTICE.version &&
    Reflect.get(record, 'sha256') === BUYING_AGENT_NOTICE.sha256
  )
}

export function consentStoreOf(secure: KeyStore): ConsentStore {
  return {
    load: async (userId) => {
      const key = consentKey(userId)
      return key === null ? false : isCurrentGrant(await secure.getItemAsync(key))
    },
    save: async (userId, at) => {
      const key = consentKey(userId)
      if (key === null) throw new Error('no consent key for this user ID')
      const { purpose, version, sha256 } = BUYING_AGENT_NOTICE
      await secure.setItemAsync(key, JSON.stringify({ purpose, version, sha256, granted_at: at }))
    },
  }
}
