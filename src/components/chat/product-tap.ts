import type { ChatProductContext } from '../../lib/chat-types'

export type QuickStore = 'blinkit'

export type ProductTap =
  | { readonly kind: 'buy'; readonly message: string }
  | { readonly kind: 'open'; readonly url: string }
  | { readonly kind: 'none' }

const QUICK_STORE_TOOLS: Readonly<Record<string, QuickStore>> = {
  qc_deliverable_products: 'blinkit',
}

const STORE_NAME: Readonly<Record<QuickStore, string>> = {
  blinkit: 'Blinkit',
}

export const QUICK_STORE_HINT: Readonly<Record<QuickStore, string>> = {
  blinkit: 'Tap to buy on Blinkit',
}

export function quickStoreOf(steps: readonly { readonly name: string }[]): QuickStore | null {
  for (const step of steps) {
    const store = QUICK_STORE_TOOLS[step.name]
    if (store !== undefined) return store
  }
  return null
}

function productLabel(product: Pick<ChatProductContext, 'brand' | 'product_name'>): string {
  const name = product.product_name.trim()
  const brand = product.brand.trim()
  return brand.length === 0 || name.toLowerCase().startsWith(brand.toLowerCase()) ? name : `${brand} ${name}`
}

export function productTapOf(
  product: Pick<ChatProductContext, 'brand' | 'product_name' | 'primary_buy_link'>,
  store: QuickStore | null,
  canAsk: boolean,
): ProductTap {
  if (store !== null) return canAsk ? { kind: 'buy', message: `Buy ${productLabel(product)} on ${STORE_NAME[store]}` } : { kind: 'none' }
  const url = product.primary_buy_link?.url
  return url ? { kind: 'open', url } : { kind: 'none' }
}
