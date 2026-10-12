import { AppState } from 'react-native'
import type { AppLifecycle } from './chat/stream/DirectChatSession'

function isForeground(state: string | null | undefined): boolean {
  return state !== 'background'
}

export const appLifecycle: AppLifecycle = {
  isForeground: () => isForeground(AppState.currentState),
  subscribe: listener => {
    let last = isForeground(AppState.currentState)
    const subscription = AppState.addEventListener('change', state => {
      const next = isForeground(state)
      if (next === last) return
      last = next
      listener(next)
    })
    return () => subscription.remove()
  },
}
