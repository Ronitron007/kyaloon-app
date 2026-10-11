import { act, locate } from './act'
import { observe } from './observe'

const runtime = { version: 1, observe, act, locate } as const

declare global {
  var __ky: typeof runtime | undefined
}

globalThis.__ky = runtime
