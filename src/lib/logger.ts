export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type LogSink = {
  breadcrumb: (level: LogLevel, event: string, fields: Record<string, unknown>) => void
  captureError: (error: unknown, event: string, fields: Record<string, unknown>) => void
  captureMessage: (event: string, fields: Record<string, unknown>) => void
}

const SENSITIVE_KEY = /token|secret|password|authorization|cookie|oauth_code|auth_code|code_verifier/i

type LoggerConsole = Pick<Console, 'debug' | 'info' | 'warn' | 'error'>

export type Logger = {
  debug: (event: string, fields?: Record<string, unknown>) => void
  info: (event: string, fields?: Record<string, unknown>) => void
  warn: (event: string, fields?: Record<string, unknown>) => void
  error: (event: string, fields?: Record<string, unknown>) => void
}

let logSink: LogSink | null = null

export function setLogSink(sink: LogSink | null): void {
  logSink = sink
}

function sanitizeFields(fields: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!fields) return {}
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (!SENSITIVE_KEY.test(key)) out[key] = value
  }
  return out
}

function runSink(action: () => void): void {
  try {
    action()
  } catch {
  }
}

export function createLogger(options: { isDev: boolean, console: LoggerConsole }): Logger {
  const { isDev, console: consoleRef } = options

  function emit(level: LogLevel, event: string, fields?: Record<string, unknown>): void {
    const safe = sanitizeFields(fields)
    if (isDev) {
      try {
        if (level === 'debug') consoleRef.debug(event, safe)
        else if (level === 'info') consoleRef.info(event, safe)
        else if (level === 'warn') consoleRef.warn(event, safe)
        else consoleRef.error(event, safe)
      } catch {
      }
      return
    }
    const sink = logSink
    if (!sink) return
    if (level === 'error') {
      const err = fields?.error
      if (err instanceof Error) {
        runSink(() => sink.captureError(err, event, safe))
      } else {
        runSink(() => sink.captureMessage(event, safe))
      }
      return
    }
    if (level === 'info' || level === 'warn') {
      runSink(() => sink.breadcrumb(level, event, safe))
    }
  }

  return {
    debug: (event, fields) => emit('debug', event, fields),
    info: (event, fields) => emit('info', event, fields),
    warn: (event, fields) => emit('warn', event, fields),
    error: (event, fields) => emit('error', event, fields),
  }
}

export const logger = createLogger({
  isDev: typeof __DEV__ !== 'undefined' && __DEV__,
  console: console,
})
