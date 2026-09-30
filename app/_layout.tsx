import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { AuthProvider } from '../src/lib/auth-context'
import { ChatProvider } from '../src/components/chat/ChatProvider'
import { colors } from '../src/components/chat/theme'

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <ChatProvider>
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />
        </ChatProvider>
      </AuthProvider>
    </SafeAreaProvider>
  )
}
