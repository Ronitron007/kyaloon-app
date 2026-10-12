import type { ChatSocketOptions } from './stream/ChatSession'

type ReactNativeWebSocket = new (
  url: string,
  protocols?: string | string[],
  options?: { headers?: Record<string, string> },
) => WebSocket

export function createChatSocket(
  url: string,
  protocols?: string | string[],
  options?: ChatSocketOptions,
): WebSocket {
  const devOrigin = typeof __DEV__ !== 'undefined' && __DEV__
    ? process.env.EXPO_PUBLIC_WS_ORIGIN
    : undefined
  const headers: Record<string, string> = { ...options?.headers }
  if (devOrigin) headers.origin = devOrigin
  if (Object.keys(headers).length === 0) return new WebSocket(url, protocols)
  const Socket = WebSocket as unknown as ReactNativeWebSocket
  return new Socket(url, protocols, { headers })
}
