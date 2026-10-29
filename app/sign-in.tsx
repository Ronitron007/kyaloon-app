import { useEffect, useState } from 'react'
import { Alert, Platform, Text, View } from 'react-native'
import { router, type ErrorBoundaryProps } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { Button } from 'heroui-native'
import { makeRedirectUri } from 'expo-auth-session'
import { ErrorFallback } from '../src/components/ErrorFallback'
import { supabase, supabaseConfigured } from '../src/lib/supabase'

WebBrowser.maybeCompleteAuthSession()

const redirectTo = makeRedirectUri({ scheme: 'kyaloon', path: 'auth/callback' })

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <ErrorFallback error={props.error} retry={props.retry} where="sign-in" />
}

export default function SignInScreen() {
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
    <View className="flex-1 bg-background justify-center p-7 gap-4">
      <Text className="text-4xl font-semibold text-accent">Kyaloon</Text>
      <Text className="text-base text-muted">Sign in to chat.</Text>
      {appleAvailable ? (
        <Button isDisabled={busy} onPress={() => { void handleAppleSignIn() }} className="bg-black dark:bg-white">
          <Button.Label className="text-white dark:text-black">Sign in with Apple</Button.Label>
        </Button>
      ) : null}
      <Button isDisabled={busy} onPress={() => { void handleGoogleSignIn() }}>
        <Button.Label>Continue with Google</Button.Label>
      </Button>
      {!supabaseConfigured ? (
        <Text className="text-[13px] text-field-placeholder">
          Supabase env is empty, so Apple and Google stay on this screen until the project URL and publishable key are set.
        </Text>
      ) : null}
    </View>
  )
}
