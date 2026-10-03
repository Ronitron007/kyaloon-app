import { describe, expect, it } from 'vitest'
import { resolveChatTransport } from './transport-config'

const API = 'https://api.kyaloon.in/api'

function resolve(chatApiUrl: string | undefined, isDev = false) {
  return resolveChatTransport({ chatApiUrl, apiBase: API, isDev })
}

describe('resolveChatTransport', () => {
  it('keeps the Railway transport when the value is unset or empty', () => {
    expect(resolve(undefined)).toEqual({ kind: 'legacy', apiBase: API })
    expect(resolve('')).toEqual({ kind: 'legacy', apiBase: API })
    expect(resolve('   ')).toEqual({ kind: 'legacy', apiBase: API })
  })

  it('selects the direct transport for an https origin', () => {
    expect(resolve('https://chat.kyaloon.in')).toEqual({ kind: 'direct', origin: 'https://chat.kyaloon.in', apiBase: API })
    expect(resolve('https://chat.kyaloon.in/')).toEqual({ kind: 'direct', origin: 'https://chat.kyaloon.in', apiBase: API })
  })

  it('allows http only in a development build', () => {
    expect(resolve('http://localhost:8787', true)).toEqual({ kind: 'direct', origin: 'http://localhost:8787', apiBase: API })
    expect(resolve('http://localhost:8787', false).kind).toBe('invalid')
  })

  it.each([
    ['not a url', 'chat.kyaloon.in'],
    ['a path', 'https://chat.kyaloon.in/api'],
    ['a chat path', 'https://chat.kyaloon.in/chat'],
    ['a query', 'https://chat.kyaloon.in/?a=1'],
    ['a fragment', 'https://chat.kyaloon.in/#x'],
    ['credentials', 'https://user:pass@chat.kyaloon.in'],
    ['a socket scheme', 'wss://chat.kyaloon.in'],
  ])('makes chat unavailable for %s, and never selects Railway', (_name, value) => {
    const config = resolve(value, true)
    expect(config.kind).toBe('invalid')
  })
})
