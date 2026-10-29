import { useEffect, useRef } from 'react'
import { usePathname } from 'expo-router'
import { analytics } from './analytics'
import { useAuth } from './auth-context'
import { setMonitoringUser } from './monitoring'

export function useObservability(): void {
  const pathname = usePathname()
  const { user, loading } = useAuth()
  const identified = useRef<string | null>(null)

  useEffect(() => {
    analytics.screen(pathname)
  }, [pathname])

  const userId = user?.id ?? null

  useEffect(() => {
    if (loading || userId === identified.current) return
    const previous = identified.current
    identified.current = userId
    if (userId) {
      analytics.identify(userId)
      setMonitoringUser(userId)
    } else if (previous) {
      analytics.reset()
      setMonitoringUser(null)
    }
  }, [loading, userId])
}

export function ObservabilityHost(): null {
  useObservability()
  return null
}
