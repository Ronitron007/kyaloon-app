import type { ComponentType } from 'react'
import * as Sentry from '@sentry/react-native'
import { observabilityConfig } from './observability-config'
import { logger, setLogSink, type LogSink } from './logger'

let monitoringStarted = false

function createSentrySink(): LogSink {
  return {
    breadcrumb(level, event, fields) {
      Sentry.addBreadcrumb({
        category: 'log',
        message: event,
        level: level === 'warn' ? 'warning' : level === 'error' ? 'error' : 'info',
        data: fields,
      })
    },
    captureError(error, event, fields) {
      Sentry.captureException(error, { extra: { event, ...fields } })
    },
    captureMessage(event, fields) {
      Sentry.captureMessage(event, { extra: fields })
    },
  }
}

export function initMonitoring(): void {
  if (monitoringStarted) return
  monitoringStarted = true
  if (observabilityConfig.sentryDsn === null) return
  try {
    Sentry.init({
      dsn: observabilityConfig.sentryDsn,
      environment: observabilityConfig.environment,
      enabled: true,
      sendDefaultPii: false,
      tracesSampleRate: 0.2,
      attachStacktrace: true,
      enableAutoSessionTracking: true,
    })
    setLogSink(createSentrySink())
  } catch {
    setLogSink(null)
  }
}

export function setMonitoringUser(id: string | null): void {
  if (observabilityConfig.sentryDsn === null) return
  try {
    Sentry.setUser(id ? { id } : null)
  } catch {
  }
}

export function reportError(error: unknown, context: Record<string, unknown>): void {
  logger.error('app.error', { error, ...context })
}

export function wrapRoot<P extends Record<string, unknown>>(
  component: ComponentType<P>,
): ComponentType<P> {
  if (observabilityConfig.sentryDsn === null) return component
  return Sentry.wrap(component)
}
