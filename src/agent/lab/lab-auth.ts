import type { ChatAuth, ChatTokenResult } from '../../lib/chat/auth-coordinator'

const LAB_TOKEN = 'agent-lab'

const TOKEN_SECONDS = 3600

export function labAuth(now: () => number): ChatAuth {
  const token = async (): Promise<ChatTokenResult> => ({ kind: 'token', token: LAB_TOKEN, expiresAt: now() / 1000 + TOKEN_SECONDS })
  return { token, forceRefresh: token }
}
