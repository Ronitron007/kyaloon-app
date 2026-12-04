import * as Crypto from 'expo-crypto'
import { AgentBrowserModule } from '../../../modules/agent-browser'
import { appLifecycle } from '../../lib/app-lifecycle'
import { logger } from '../../lib/logger'
import { refreshAgentSessions } from '../../lib/chat-api'
import { createAgentBrowser } from '../browser/agentBrowser'
import { createAgentClient, type AgentClient } from './index'
import { expoSqlPort } from './expo-sql'

const AGENT_DATABASE = 'kyaloon-agent.db'

const sql = expoSqlPort(AGENT_DATABASE)
const browser = createAgentBrowser(AgentBrowserModule)

export function createProductionAgent(userId: string, openChat: (chatId: string) => void): AgentClient {
  return createAgentClient({
    userId,
    sql,
    browser,
    lifecycle: appLifecycle,
    newId: () => Crypto.randomUUID(),
    now: Date.now,
    openChat,
    refresh: () => refreshAgentSessions(userId),
    log: (event, fields) => { logger.info(event, fields) },
  })
}
