export type ObservabilityEnv = {
  EXPO_PUBLIC_SENTRY_DSN?: string
  EXPO_PUBLIC_POSTHOG_KEY?: string
  EXPO_PUBLIC_POSTHOG_HOST?: string
  EXPO_PUBLIC_APP_ENV?: string
}

export type ObservabilityConfig = {
  sentryDsn: string | null
  posthogKey: string | null
  posthogHost: string
  environment: string
}

const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com'

function emptyToNull(value: string | undefined): string | null {
  if (value === undefined) return null
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

export function readObservabilityConfig(env: ObservabilityEnv, isDev: boolean): ObservabilityConfig {
  const appEnv = emptyToNull(env.EXPO_PUBLIC_APP_ENV)
  const environment = appEnv ?? (isDev ? 'development' : 'production')
  const posthogHost = emptyToNull(env.EXPO_PUBLIC_POSTHOG_HOST) ?? DEFAULT_POSTHOG_HOST
  return {
    sentryDsn: emptyToNull(env.EXPO_PUBLIC_SENTRY_DSN),
    posthogKey: emptyToNull(env.EXPO_PUBLIC_POSTHOG_KEY),
    posthogHost,
    environment,
  }
}

export const observabilityConfig = readObservabilityConfig(
  {
    EXPO_PUBLIC_SENTRY_DSN: process.env.EXPO_PUBLIC_SENTRY_DSN,
    EXPO_PUBLIC_POSTHOG_KEY: process.env.EXPO_PUBLIC_POSTHOG_KEY,
    EXPO_PUBLIC_POSTHOG_HOST: process.env.EXPO_PUBLIC_POSTHOG_HOST,
    EXPO_PUBLIC_APP_ENV: process.env.EXPO_PUBLIC_APP_ENV,
  },
  typeof __DEV__ !== 'undefined' && __DEV__,
)
