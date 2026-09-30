import type { ChatSocketOptions } from './stream/ChatSession'

/** RN WebSocket accepts `{ headers }` as a third argument. DOM lib types stop at two. */
type ReactNativeWebSocket = new (
  url: string,
  protocols?: string | string[],
  options?: { headers?: Record<string, string> },
) => WebSocket

/**
 * React Native always sends Origin (the socket URL rewritten to http/https).
 * A physical device pointed at a LAN or tunnel API is rejected unless that
 * origin is on the proxy allow-list. In dev, EXPO_PUBLIC_WS_ORIGIN overrides it.
 * Release builds leave the header unset.
 */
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
