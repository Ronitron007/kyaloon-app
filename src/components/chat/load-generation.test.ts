import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))

function read(rel: string): string {
  return readFileSync(join(here, rel), 'utf8')
}

function between(source: string, start: string, end: string): string {
  const from = source.indexOf(start)
  const to = source.indexOf(end, from + start.length)
  return source.slice(from, to)
}

describe('stop chat load wiring', () => {
  it('declares optional isLoading on ChatEntry', () => {
    expect(read('../../lib/chat-types.ts')).toMatch(/isLoading\?\s*:\s*boolean/)
  })

  it('guards startup, reload and switch loads with the current generation', () => {
    const provider = read('./ChatProvider.tsx')
    const startup = between(provider, 'const init = async', 'void init()')
    const reload = between(provider, 'const reloadEntry = useCallback', 'const stampCursor')
    const switched = between(provider, 'const switchConversation = useCallback', 'const createConversation')
    expect(provider).toContain('createLoadGenerations()')
    for (const body of [startup, reload, switched]) {
      expect(body).toContain('applyIfCurrent(')
      expect(body).toContain('.end(')
      expect(body).toMatch(/isLoading:\s*true/)
      expect(body).toMatch(/isLoading:\s*false/)
    }
  })

  it('derives composerDisabled from composerStateOf', () => {
    const screen = read('./ChatScreen.tsx')
    expect(screen).toMatch(/const state = composerStateOf\(\s*activeEntry,\s*lock,\s*\{\s*initialized:\s*isInitialized,\s*authLoading:\s*loading\s*\}\s*\)/)
    expect(screen).toMatch(/const composerDisabled = state\.send === 'disabled'/)
    expect(screen).not.toContain('const composerDisabled = !isInitialized || loading')
  })
})
