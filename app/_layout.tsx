import '../global.css'
import '../src/lib/observability-init'

import { Stack } from 'expo-router'
import type { ErrorBoundaryProps } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { HeroUINativeProvider } from 'heroui-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useCSSVariable } from 'uniwind'
import { createProductionAgent } from '../src/agent/client/production'
import { ChatBrowserLayer } from '../src/components/agent/AgentBrowserLayer'
import { ChatAgentUi } from '../src/components/agent/AgentUiProvider'
import { ChatProvider } from '../src/components/chat/ChatProvider'
import { ErrorFallback } from '../src/components/ErrorFallback'
import { RootErrorBoundary } from '../src/components/RootErrorBoundary'
import { cssColor } from '../src/lib/css-color'
import { AuthProvider } from '../src/lib/auth-context'
import { wrapRoot } from '../src/lib/monitoring'
import { setChatAgentFactory } from '../src/lib/chat-api'
import { ObservabilityHost } from '../src/lib/use-observability'

setChatAgentFactory(createProductionAgent)

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return (
    <SafeAreaProvider>
      <HeroUINativeProvider>
        <ErrorFallback error={props.error} retry={props.retry} where="layout" />
      </HeroUINativeProvider>
    </SafeAreaProvider>
  )
}

function RootLayout() {
  const background = cssColor(useCSSVariable('--color-background'))
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <HeroUINativeProvider>
            <RootErrorBoundary>
              <AuthProvider>
                <ObservabilityHost />
                <ChatProvider>
                  <StatusBar style="auto" />
                  <ChatAgentUi>
                    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: background } }} />
                    <ChatBrowserLayer />
                  </ChatAgentUi>
                </ChatProvider>
              </AuthProvider>
            </RootErrorBoundary>
          </HeroUINativeProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

export default wrapRoot(RootLayout)
