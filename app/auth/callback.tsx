import { useEffect, useRef } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { supabase, supabaseConfigured } from '../../src/lib/supabase'
import { colors } from '../../src/components/chat/theme'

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
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream }}>
      <ActivityIndicator color={colors.brand} />
    </View>
  )
}
