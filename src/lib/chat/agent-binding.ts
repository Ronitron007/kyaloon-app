import type { ChatTransportSession, SessionAgent } from './stream/ChatTransportSession'

export interface BoundAgent extends SessionAgent {
  readonly userId: string
  stop(options: { readonly forget: boolean }): Promise<void>
}

export type AgentFactory<A extends BoundAgent> = (userId: string, openChat: (chatId: string) => void) => A

export interface AgentBinding<A extends BoundAgent> {
  setFactory(factory: AgentFactory<A> | null): void
  bind(userId: string | null, leaving: boolean, openChat: (chatId: string, userId: string) => void): A | null
  current(userId: string): A | null
  closeSession(userId: string, chatId: string, session: Pick<ChatTransportSession, 'abort' | 'close'>): 'held' | 'closed'
}

export function createAgentBinding<A extends BoundAgent>(): AgentBinding<A> {
  let factory: AgentFactory<A> | null = null
  let agent: A | null = null
  const current = (userId: string): A | null => (agent?.userId === userId ? agent : null)
  return {
    setFactory(next) {
      factory = next
    },
    bind(userId, leaving, openChat) {
      if (agent && (leaving || agent.userId !== userId)) {
        void agent.stop({ forget: leaving })
        agent = null
      }
      if (userId !== null && !agent && factory) agent = factory(userId, chatId => openChat(chatId, userId))
      return agent
    },
    current,
    closeSession(userId, chatId, session) {
      if (current(userId)?.holds(chatId) === true) {
        session.abort()
        return 'held'
      }
      session.close()
      return 'closed'
    },
  }
}
