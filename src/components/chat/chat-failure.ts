import type { ChatEntry, RetryTurn } from '../../lib/chat-types'
import { ChatHttpError } from '../../lib/chat/direct-http'
import { ChatTurnError } from '../../lib/chat/stream/DirectChatSession'

export function applyTurnFailure(entry: ChatEntry, error: unknown, retry: RetryTurn): ChatEntry {
  if (!(error instanceof ChatTurnError)) return entry
  if (error.kind === 'retryable') return { ...entry, retryTurn: retry, needsReload: true }
  if (error.kind === 'auth') return { ...entry, retryTurn: null, needsReload: true }
  if (error.kind === 'unavailable') return { ...entry, retryTurn: null, loadError: 'not_found' }
  return { ...entry, retryTurn: null }
}

export function needsReloadBeforeSend(entry: ChatEntry | undefined): boolean {
  return !!entry && (entry.needsReload || entry.loadError === 'unavailable')
}

export function shouldLoadOnSwitch(entry: ChatEntry | undefined): boolean {
  return !entry || entry.loadError === 'unavailable'
}

export function shouldForgetLastChat(error: unknown): boolean {
  if (error instanceof ChatHttpError) return error.status === 403 || error.status === 404
  return true
}

function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== 'object' || !('status' in error)) return undefined
  return typeof error.status === 'number' ? error.status : undefined
}

export function loadErrorFor(error: unknown): 'not_found' | 'forbidden' | 'unavailable' {
  if (error instanceof ChatHttpError && error.retryable) return 'unavailable'
  return statusOf(error) === 403 ? 'forbidden' : 'not_found'
}
