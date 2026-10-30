import PostHog from 'posthog-react-native'
import type { PostHogEventProperties } from '@posthog/core'
import Storage from 'expo-sqlite/kv-store'
import { observabilityConfig } from './observability-config'
import { logger } from './logger'

const posthogClient = observabilityConfig.posthogKey
  ? new PostHog(observabilityConfig.posthogKey, {
      host: observabilityConfig.posthogHost,
      customStorage: Storage,
      captureAppLifecycleEvents: true,
      errorTracking: { autocapture: false },
    })
  : null

async function runAnalytics(action: () => void | Promise<void>): Promise<void> {
  if (posthogClient === null) return
  try {
    await action()
  } catch (error) {
    logger.warn('analytics.failed', { error: error instanceof Error ? error.name : typeof error })
  }
}

export const analytics = {
  capture(event: string, props?: PostHogEventProperties): void {
    void runAnalytics(() => posthogClient?.capture(event, props))
  },
  screen(name: string, props?: PostHogEventProperties): void {
    void runAnalytics(() => posthogClient?.screen(name, props))
  },
  identify(id: string): void {
    void runAnalytics(() => {
      posthogClient?.identify(id)
    })
  },
  reset(): void {
    void runAnalytics(() => {
      posthogClient?.reset()
    })
  },
}
