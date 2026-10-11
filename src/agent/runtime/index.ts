const runtime = { version: 1 } as const

declare global {
  var __ky: typeof runtime
}

globalThis.__ky = runtime
