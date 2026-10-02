import '../global.css'

import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { HeroUINativeProvider } from 'heroui-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Uniwind, useCSSVariable } from 'uniwind'
import { ChatProvider } from '../src/components/chat/ChatProvider'
import { cssColor } from '../src/lib/css-color'
import { AuthProvider } from '../src/lib/auth-context'

// The app is light only (spec 04c R9).
Uniwind.setTheme('light')

export default function RootLayout() {
  const background = cssColor(useCSSVariable('--color-background'))
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <HeroUINativeProvider>
            <AuthProvider>
              <ChatProvider>
                <StatusBar style="dark" />
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: background } }} />
              </ChatProvider>
            </AuthProvider>
          </HeroUINativeProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
