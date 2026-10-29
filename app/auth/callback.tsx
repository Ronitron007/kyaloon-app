import { useEffect, useRef } from 'react'
import { View } from 'react-native'
import { router, useLocalSearchParams, type ErrorBoundaryProps } from 'expo-router'
import { Spinner } from 'heroui-native'
import { ErrorFallback } from '../../src/components/ErrorFallback'
import { supabase, supabaseConfigured } from '../../src/lib/supabase'

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <ErrorFallback error={props.error} retry={props.retry} where="auth-callback" />
}

export default function AuthCallback() {
  const params = useLocalSearchParams<{ code?: string; error_description?: string }>()
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const code = typeof params.code === 'string' ? params.code : undefined
    if (!code || !supabaseConfigured) {
      router.replace('/sign-in')
      return
    }
    void supabase.auth.exchangeCodeForSession(code).finally(() => {
      router.replace('/')
    })
  }, [params.code])

  return (
    <View className="flex-1 items-center justify-center bg-background">
      <Spinner />
    </View>
  )
}
