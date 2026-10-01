import { useEffect, useState } from 'react'
import { Alert, Platform, Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { makeRedirectUri } from 'expo-auth-session'
import { supabase, supabaseConfigured } from '../src/lib/supabase'
import { useChatContext } from '../src/components/chat/ChatProvider'
import { colors } from '../src/components/chat/theme'

WebBrowser.maybeCompleteAuthSession()

const redirectTo = makeRedirectUri({ scheme: 'kyaloon', path: 'auth/callback' })

export default function SignInScreen() {
  const { preserveChatReturnAfterSignIn } = useChatContext()
  const [appleAvailable, setAppleAvailable] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (Platform.OS !== 'ios') return
    void import('expo-apple-authentication').then(async AppleAuthentication => {
      setAppleAvailable(await AppleAuthentication.isAvailableAsync())
    }).catch(() => setAppleAvailable(false))
  }, [])

  const goToChat = () => router.replace('/')

  const handleAppleSignIn = async () => {
    if (!supabaseConfigured) {
      Alert.alert('Sign-in unavailable', 'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.')
      return
    }
    setBusy(true)
    try {
      const AppleAuthentication = await import('expo-apple-authentication')
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      })
      if (credential.identityToken) {
        const { error } = await supabase.auth.signInWithIdToken({
          provider: 'apple',
          token: credential.identityToken,
        })
        if (error) Alert.alert('Sign-in error', error.message)
        else goToChat()
      }
    } catch (error: unknown) {
      const code = (error as { code?: string }).code
      if (code !== 'ERR_REQUEST_CANCELED') {
        Alert.alert('Sign-in error', 'Apple sign-in failed.')
      }
    } finally {
      setBusy(false)
    }
  }

  const handleGoogleSignIn = async () => {
    if (!supabaseConfigured) {
      Alert.alert('Sign-in unavailable', 'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.')
      return
    }
    setBusy(true)
    try {
      preserveChatReturnAfterSignIn()
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
        },
      })
      if (error) {
        Alert.alert('Sign-in error', error.message)
        return
      }
      if (!data?.url) {
        Alert.alert('Sign-in error', 'Google did not return a sign-in URL.')
        return
      }
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo)
      if (result.type !== 'success') return
      const url = new URL(result.url)
      const oauthError = url.searchParams.get('error_description')
      if (oauthError) {
        Alert.alert('Sign-in error', oauthError)
        return
      }
      const code = url.searchParams.get('code')
      if (!code) {
        Alert.alert('Sign-in error', 'The redirect did not include a sign-in code.')
        return
      }
      const exchanged = await supabase.auth.exchangeCodeForSession(code)
      if (exchanged.error) Alert.alert('Sign-in error', exchanged.error.message)
      else goToChat()
    } catch {
      Alert.alert('Sign-in error', 'Google sign-in failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.cream, justifyContent: 'center', padding: 28, gap: 16 }}>
      <Text style={{ fontSize: 36, color: colors.brand, fontWeight: '600' }}>Kyaloon</Text>
      <Text style={{ color: colors.muted, fontSize: 16 }}>Sign in to keep this conversation. You can also keep chatting as a guest.</Text>
      {appleAvailable ? (
        <Pressable disabled={busy} onPress={() => { void handleAppleSignIn() }} style={{ backgroundColor: '#000', borderRadius: 12, paddingVertical: 14, alignItems: 'center' }}>
          <Text style={{ color: '#fff', fontWeight: '600' }}>Sign in with Apple</Text>
        </Pressable>
      ) : null}
      <Pressable disabled={busy} onPress={() => { void handleGoogleSignIn() }} style={{ backgroundColor: colors.card, borderRadius: 12, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: colors.line }}>
        <Text style={{ color: colors.ink, fontWeight: '600' }}>Continue with Google</Text>
      </Pressable>
      <Pressable onPress={goToChat} style={{ alignItems: 'center', paddingVertical: 8 }}>
        <Text style={{ color: colors.brand, fontWeight: '600' }}>Continue as guest</Text>
      </Pressable>
      {!supabaseConfigured ? (
        <Text style={{ color: colors.faint, fontSize: 13 }}>
          Supabase env is empty, so Apple and Google stay on this screen until the project URL and publishable key are set. Guest chat still opens.
        </Text>
      ) : null}
    </View>
  )
}
