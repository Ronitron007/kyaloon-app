export type ChatTransportConfig =
  | { kind: 'legacy'; apiBase: string }
  | { kind: 'direct'; origin: string; apiBase: string }
  | { kind: 'invalid'; reason: string }

export interface ChatTransportInput {
  chatApiUrl: string | undefined
  apiBase: string
  isDev: boolean
}

function invalid(reason: string): ChatTransportConfig {
  return { kind: 'invalid', reason }
}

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
