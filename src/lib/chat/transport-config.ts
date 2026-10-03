/**
 * Which server the chat socket and the chat HTTP calls use (spec 1 section 11).
 * One value selects the socket transport. In phase 1 the chat HTTP calls stay on the RealDose API in both modes.
 */
export type ChatTransportConfig =
  | { kind: 'legacy'; apiBase: string }
  | { kind: 'direct'; origin: string; apiBase: string }
  | { kind: 'invalid'; reason: string }

export interface ChatTransportInput {
  /** EXPO_PUBLIC_CHAT_API_URL. Empty or unset keeps the Railway transport. */
  chatApiUrl: string | undefined
  /** The resolved EXPO_PUBLIC_API_URL. The legacy transport uses it. */
  apiBase: string
  /** True only in a development build. Only a development build can use http. */
  isDev: boolean
}

function invalid(reason: string): ChatTransportConfig {
  return { kind: 'invalid', reason }
}

/** An invalid value makes chat unavailable. It never selects Railway. */
export function resolveChatTransport(input: ChatTransportInput): ChatTransportConfig {
  const value = input.chatApiUrl?.trim() ?? ''
  if (value.length === 0) return { kind: 'legacy', apiBase: input.apiBase }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    return invalid('EXPO_PUBLIC_CHAT_API_URL is not a URL')
  }
  const secure = url.protocol === 'https:'
  const devHttp = input.isDev && url.protocol === 'http:'
  if (!secure && !devHttp) return invalid('EXPO_PUBLIC_CHAT_API_URL must use https')
  if (url.username.length > 0 || url.password.length > 0) {
    return invalid('EXPO_PUBLIC_CHAT_API_URL must not hold credentials')
  }
  if (url.pathname !== '/' || url.search.length > 0 || url.hash.length > 0) {
    return invalid('EXPO_PUBLIC_CHAT_API_URL must be an origin with no path, query or fragment')
  }
  return { kind: 'direct', origin: url.origin, apiBase: input.apiBase }
}
