import { AppState } from 'react-native'
import type { AppLifecycle } from './chat/stream/DirectChatSession'

/** AppState gives 'active', 'inactive', 'background' or no value yet. Only 'background' stops the socket timers. */
function isForeground(state: string | null | undefined): boolean {
  return state !== 'background'
}

/** Foreground and background changes for the direct chat socket (spec 1 section 9). */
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
