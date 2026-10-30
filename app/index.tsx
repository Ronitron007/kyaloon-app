import type { ErrorBoundaryProps } from 'expo-router'
import { ErrorFallback } from '../src/components/ErrorFallback'

export { ChatScreen as default } from '../src/components/chat/ChatScreen'

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <ErrorFallback error={props.error} retry={props.retry} where="index" />
}
