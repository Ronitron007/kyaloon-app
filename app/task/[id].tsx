import type { ReactElement } from 'react'
import { Redirect, useLocalSearchParams } from 'expo-router'
import { RunScreen } from '../../src/components/agent/RunScreen'

export default function TaskRoute(): ReactElement {
  const { id } = useLocalSearchParams<{ id: string }>()
  if (typeof id !== 'string' || id.length === 0) return <Redirect href="/" />
  return <RunScreen chatId={id} />
}
