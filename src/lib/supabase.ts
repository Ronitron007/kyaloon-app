import 'react-native-url-polyfill/auto'
import { AppState } from 'react-native'
import { createClient } from '@supabase/supabase-js'
import { secureStoreAdapter } from './secure-store-adapter'

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? ''
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ''

export const supabaseConfigured = supabaseUrl.length > 0 && supabasePublishableKey.length > 0

export const supabase = createClient(
  supabaseConfigured ? supabaseUrl : 'https://example.supabase.co',
  supabaseConfigured ? supabasePublishableKey : 'publishable-key-not-configured',
  {
    auth: {
      storage: secureStoreAdapter,
      autoRefreshToken: supabaseConfigured,
      persistSession: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  },
)

AppState.addEventListener('change', (state) => {
  if (!supabaseConfigured) return
  if (state === 'active') {
    supabase.auth.startAutoRefresh()
  } else {
    supabase.auth.stopAutoRefresh()
  }
})
