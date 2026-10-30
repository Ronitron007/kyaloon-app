import { useEffect } from 'react'
import { Text, View } from 'react-native'
import { Button } from 'heroui-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { logger } from '../lib/logger'

type ErrorFallbackProps = {
  error: Error
  retry: () => void | Promise<void>
  where: string
  skipReport?: boolean
}

export function ErrorFallback({ error, retry, where, skipReport = false }: ErrorFallbackProps) {
  useEffect(() => {
    if (skipReport) return
    logger.error('ui.error_boundary', { error, where })
  }, [error, where, skipReport])

  const showDevMessage = typeof __DEV__ !== 'undefined' && __DEV__

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom', 'left', 'right']}>
      <View className="flex-1 justify-center px-7 gap-4">
        <Text className="text-2xl font-semibold text-foreground" accessibilityRole="header">
          Something went wrong
        </Text>
        <Text className="text-base text-muted">
          The app hit an unexpected error. You can try again.
        </Text>
        {showDevMessage ? (
          <Text className="text-xs text-muted font-mono" selectable>
            {error.message}
          </Text>
        ) : null}
        <Button
          variant="primary"
          accessibilityRole="button"
          accessibilityLabel="Try again"
          onPress={() => { void retry() }}
        >
          <Button.Label>Try again</Button.Label>
        </Button>
      </View>
    </SafeAreaView>
  )
}
