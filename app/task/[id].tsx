import type { ReactElement } from 'react'
import { Redirect, useLocalSearchParams, type ErrorBoundaryProps } from 'expo-router'
import { ErrorFallback } from '../../src/components/ErrorFallback'
import { RunScreen } from '../../src/components/agent/RunScreen'

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <ErrorFallback error={props.error} retry={props.retry} where="task" />
}

export default function TaskRoute(): ReactElement {
  const { id } = useLocalSearchParams<{ id: string }>()
  if (typeof id !== 'string' || id.length === 0) return <Redirect href="/" />
  return <RunScreen chatId={id} />
}
