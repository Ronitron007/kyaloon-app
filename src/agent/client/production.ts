import { createElement, useEffect, useState, type ReactElement } from 'react'
import { StyleSheet } from 'react-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { AgentBrowserModule, AgentBrowserView } from '../../../modules/agent-browser'
import { useChatContext } from '../../components/chat/ChatProvider'
import { appLifecycle } from '../../lib/app-lifecycle'
import { refreshAgentSessions } from '../../lib/chat-api'
import { createAgentBrowser } from '../browser/agentBrowser'
import { loadDataStoreId } from '../browser/dataStore'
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
    log: (event, fields) => console.info(event, fields),
  })
}

export function AgentBrowserHost(): ReactElement | null {
  const { agent } = useChatContext()
  const present = agent !== null
  const [dataStoreId, setDataStoreId] = useState<string | null>(null)

  useEffect(() => {
    if (!present || dataStoreId !== null) return
    let cancelled = false
    loadDataStoreId(SecureStore, () => Crypto.randomUUID()).then(
      (id) => {
        if (!cancelled) setDataStoreId(id)
      },
      (error: unknown) => console.info('agent_browser_host.data_store_failed', { error: error instanceof Error ? error.name : typeof error }),
    )
    return () => {
      cancelled = true
    }
  }, [present, dataStoreId])

  if (!present || dataStoreId === null) return null
  return createElement(AgentBrowserView, { dataStoreId, style: StyleSheet.absoluteFill })
}
