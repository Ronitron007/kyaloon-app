import { describe, expect, it } from 'vitest'
import { readObservabilityConfig } from './observability-config'

describe('readObservabilityConfig', () => {
  it('maps env values and defaults', () => {
    expect(readObservabilityConfig({}, true)).toEqual({
      sentryDsn: null,
      posthogKey: null,
      posthogHost: 'https://us.i.posthog.com',
      environment: 'development',
    })
    expect(readObservabilityConfig({}, false)).toMatchObject({ environment: 'production' })
    expect(readObservabilityConfig({
      EXPO_PUBLIC_SENTRY_DSN: ' https://s.example/1 ',
      EXPO_PUBLIC_POSTHOG_KEY: 'phc_x',
      EXPO_PUBLIC_POSTHOG_HOST: 'https://eu.i.posthog.com',
      EXPO_PUBLIC_APP_ENV: 'preview',
    }, true)).toEqual({
      sentryDsn: 'https://s.example/1',
      posthogKey: 'phc_x',
      posthogHost: 'https://eu.i.posthog.com',
      environment: 'preview',
    })
    expect(readObservabilityConfig({
      EXPO_PUBLIC_SENTRY_DSN: '   ',
      EXPO_PUBLIC_POSTHOG_KEY: '',
    }, false)).toMatchObject({
      sentryDsn: null,
      posthogKey: null,
    })
  })
})
