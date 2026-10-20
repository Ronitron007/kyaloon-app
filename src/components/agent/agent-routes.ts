import { router } from 'expo-router'

export function openRun(chatId: string): void {
  router.push({ pathname: '/task/[id]', params: { id: chatId } })
}

export function backToChat(): void {
  if (router.canGoBack()) router.back()
  else router.replace('/')
}
