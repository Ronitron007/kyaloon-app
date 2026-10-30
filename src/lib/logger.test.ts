import { describe, expect, it, vi } from 'vitest'
import { createLogger, setLogSink, type LogSink } from './logger'

describe('logger', () => {
  it('prints in dev and forwards in prod through the sink', () => {
    const consoleRef = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    }
    const devLog = createLogger({ isDev: true, console: consoleRef })
    devLog.info('dev.event', { ok: true })
    expect(consoleRef.info).toHaveBeenCalledWith('dev.event', { ok: true })

    const sink: LogSink = {
      breadcrumb: vi.fn(),
      captureError: vi.fn(),
      captureMessage: vi.fn(),
    }
    setLogSink(sink)
    const prodLog = createLogger({ isDev: false, console: consoleRef })
    prodLog.info('prod.info', { step: 1 })
    expect(sink.breadcrumb).toHaveBeenCalledWith('info', 'prod.info', { step: 1 })
    prodLog.error('prod.fail', { error: new Error('boom') })
    expect(sink.captureError).toHaveBeenCalled()
    prodLog.error('prod.msg', { detail: 'x' })
    expect(sink.captureMessage).toHaveBeenCalledWith('prod.msg', { detail: 'x' })
    setLogSink(null)
  })

  it('drops sensitive field keys', () => {
    const consoleRef = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    }
    const devLog = createLogger({ isDev: true, console: consoleRef })
    devLog.info('safe', { access_token: 'x', ok: true, oauth_code: 'y' })
    expect(consoleRef.info).toHaveBeenCalledWith('safe', { ok: true })
  })
})
