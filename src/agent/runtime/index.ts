const runtime = { version: 1 } as const

declare global {
  var __ky: typeof runtime | undefined
}

globalThis.__ky = runtime
