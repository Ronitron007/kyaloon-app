import { useEffect, useRef } from 'react'
import { View } from 'react-native'
import { router, useLocalSearchParams, type ErrorBoundaryProps } from 'expo-router'
import { Spinner } from 'heroui-native'
import { ErrorFallback } from '../../src/components/ErrorFallback'
import { logger } from '../../src/lib/logger'
import { supabase, supabaseConfigured } from '../../src/lib/supabase'

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <ErrorFallback error={props.error} retry={props.retry} where="auth-callback" />
}

function oauthParam(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function oauthParamPresent(value: string | string[] | undefined): boolean {
  if (typeof value === 'string') return value.length > 0
  if (!Array.isArray(value)) return false
  return value.some(item => item.length > 0)
}

const CODE_WAIT_MS = 3000

export default function AuthCallback() {
  const params = useLocalSearchParams<{
    code?: string | string[]
    error?: string | string[]
    error_description?: string | string[]
  }>()
  const started = useRef(false)

  useEffect(() => {
    const timer = setTimeout(() => {
      if (started.current) return
      logger.warn('auth.callback_no_code', {})
      router.replace('/sign-in')
    }, CODE_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (started.current) return
    if (oauthParamPresent(params.error) || oauthParamPresent(params.error_description)) {
      logger.warn('auth.callback_rejected', {})
      router.replace('/sign-in')
      return
    }
    const code = oauthParam(params.code)
    if (!code) return
    started.current = true
    if (!supabaseConfigured) {
      logger.warn('auth.callback_unconfigured', {})
      router.replace('/sign-in')
      return
    }
    void supabase.auth.exchangeCodeForSession(code).then(result => {
      if (result.error) {
        logger.warn('auth.callback_exchange_failed', {})
        router.replace('/sign-in')
        return
      }
      router.replace('/')
    }).catch(() => {
      logger.warn('auth.callback_exchange_failed', {})
      router.replace('/sign-in')
    })
  }, [params.code, params.error, params.error_description])

  return (
    <View className="flex-1 items-center justify-center bg-background">
      <Spinner accessibilityLabel="Loading" />
    </View>
  )
}
