import type { ChatTransportSession, SessionAgent } from './stream/ChatTransportSession'

export interface BoundAgent extends SessionAgent {
  readonly userId: string
  subscribe(listener: () => void): () => void
  stop(options: { readonly forget: boolean }): Promise<void>
}

export type AgentFactory<A extends BoundAgent> = (userId: string, openChat: (chatId: string) => void) => A

type KeptSession = Pick<ChatTransportSession, 'abort' | 'close'>

export interface AgentBinding<A extends BoundAgent> {
  setFactory(factory: AgentFactory<A> | null): void
  bind(userId: string | null, leaving: boolean, openChat: (chatId: string, userId: string) => void): A | null
  current(userId: string): A | null
  closeSession(userId: string, chatId: string, session: KeptSession): 'held' | 'closed'
  retain(userId: string, chatId: string): void
}

interface Released {
  readonly session: KeptSession
  readonly unsubscribe: () => void
}

export function createAgentBinding<A extends BoundAgent>(): AgentBinding<A> {
  let factory: AgentFactory<A> | null = null
  let agent: A | null = null
  const released = new Map<string, Released>()
  const current = (userId: string): A | null => (agent?.userId === userId ? agent : null)
  const forget = (chatId: string): Released | undefined => {
    const entry = released.get(chatId)
    released.delete(chatId)
    entry?.unsubscribe()
    return entry
  }
  return {
    setFactory(next) {
      factory = next
    },
    bind(userId, leaving, openChat) {
      if (agent && (leaving || agent.userId !== userId)) {
        void agent.stop({ forget: leaving })
        agent = null
        for (const chatId of [...released.keys()]) forget(chatId)?.session.close()
      }
      if (userId !== null && !agent && factory) agent = factory(userId, chatId => openChat(chatId, userId))
      return agent
    },
    current,
    closeSession(userId, chatId, session) {
      const holder = current(userId)
      forget(chatId)
      if (holder?.holds(chatId) !== true) {
        session.close()
        return 'closed'
      }
      session.abort()
      const unsubscribe = holder.subscribe(() => {
        if (released.get(chatId)?.session !== session || holder.holds(chatId)) return
        forget(chatId)
        session.close()
      })
      released.set(chatId, { session, unsubscribe })
      return 'held'
    },
    retain(userId, chatId) {
      if (current(userId) !== null) forget(chatId)
    },
  }
}
