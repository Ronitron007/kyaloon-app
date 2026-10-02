import { apiBase } from './api-base'
import type { ChatProductContext } from './chat-types'
import { MENTION_QUERY_LIMIT } from './mentions/rules'

export type FetchResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number | null; aborted?: boolean }

export interface AutocompleteProduct {
  id: string
  name: string
  brand: string | null
  score: number | null
  rubricVersion: string | null
  safetyStatus: string | null
  categoryName: string | null
  imageUrl: string | null
}

export interface AutocompleteCategory {
  slug: string
  name: string
  productCount: number
}

export interface AutocompleteResult {
  products: AutocompleteProduct[]
  categories: AutocompleteCategory[]
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export function parseAutocomplete(json: unknown): AutocompleteResult {
  const body = record(json)
  const products: AutocompleteProduct[] = []
  for (const item of list(body?.products)) {
    const row = record(item)
    const id = text(row?.id)
    const name = text(row?.product_name)
    if (!row || !id || !name) continue
    products.push({
      id,
      name,
      brand: text(row.brand_name),
      score: number(row.final_score),
      rubricVersion: text(row.rubric_version),
      safetyStatus: text(row.safety_status),
      categoryName: text(row.category_name),
      imageUrl: text(row.image_url),
    })
  }
  const categories: AutocompleteCategory[] = []
  for (const item of list(body?.categories)) {
    const row = record(item)
    const slug = text(row?.slug)
    const name = text(row?.name)
    if (!row || !slug || !name) continue
    categories.push({ slug, name, productCount: number(row.product_count) ?? 0 })
  }
  return { products, categories }
}

export function parseProductContext(json: unknown): ChatProductContext | null {
  const row = record(json)
  const id = text(row?.id)
  const name = text(row?.product_name)
  if (!row || !id || !name) return null
  const link = record(row.primary_buy_link)
  const url = text(link?.url)
  const price = number(link?.price_inr)
  return {
    id,
    product_name: name,
    brand: text(row.brand) ?? '',
    final_score: number(row.final_score),
    rubric_version: text(row.rubric_version),
    safety_status: text(row.safety_status),
    quality_verification_status: text(row.quality_verification_status),
    category_slug: text(row.category_slug) ?? '',
    image_url: text(row.image_url),
    primary_buy_link: link && (url || price != null)
      ? { retailer_key: text(link.retailer_key), asin: text(link.asin), price_inr: price, url: url ?? '' }
      : null,
  }
}

async function getJson(path: string, signal: AbortSignal): Promise<FetchResult<unknown>> {
  try {
    const res = await fetch(`${apiBase()}${path}`, { signal })
    if (!res.ok) return { ok: false, status: res.status }
    const data: unknown = await res.json()
    return { ok: true, data }
  } catch {
    if (signal.aborted) return { ok: false, status: null, aborted: true }
    return { ok: false, status: null }
  }
}

/** GET /autocomplete. The query is cut to 100 characters. No auth header. */
export async function fetchAutocomplete(query: string, signal: AbortSignal): Promise<FetchResult<AutocompleteResult>> {
  const q = [...query.trim()].slice(0, MENTION_QUERY_LIMIT).join('')
  const result = await getJson(`/autocomplete?q=${encodeURIComponent(q)}&type=all`, signal)
  return result.ok ? { ok: true, data: parseAutocomplete(result.data) } : result
}

/** GET /product/:id/chat-context. 404 means the product is no longer listed. */
export async function fetchProductSheet(id: string, signal: AbortSignal): Promise<FetchResult<ChatProductContext>> {
  const result = await getJson(`/product/${encodeURIComponent(id)}/chat-context`, signal)
  if (!result.ok) return result
  const data = parseProductContext(result.data)
  return data ? { ok: true, data } : { ok: false, status: null }
}
