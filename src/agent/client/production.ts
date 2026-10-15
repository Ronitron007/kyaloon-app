import { createElement, useEffect, useState, type ReactElement } from 'react'
import { StyleSheet, View } from 'react-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { AgentBrowserModule, AgentBrowserView } from '../../../modules/agent-browser'
import { useChatContext } from '../../components/chat/ChatProvider'
import { appLifecycle } from '../../lib/app-lifecycle'
import { refreshAgentSessions } from '../../lib/chat-api'
import { createAgentBrowser } from '../browser/agentBrowser'
import { loadUserDataStore, mountedDataStoreId, type LoadedDataStore } from '../browser/dataStore'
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
  const userId = agent?.userId ?? null
  const [loaded, setLoaded] = useState<LoadedDataStore | null>(null)

  useEffect(() => {
    if (userId === null) return
    let cancelled = false
    loadUserDataStore(SecureStore, userId, () => Crypto.randomUUID()).then(
      (store) => {
        if (cancelled) return
        if (store === null) console.info('agent_browser_host.data_store_refused', { reason: 'unsafe_user_id' })
        setLoaded(store)
      },
      (error: unknown) => console.info('agent_browser_host.data_store_failed', { error: error instanceof Error ? error.name : typeof error }),
    )
    return () => {
      cancelled = true
    }
  }, [userId])

  const dataStoreId = mountedDataStoreId(loaded, userId)
  if (dataStoreId === null) return null
  return createElement(
    View,
    { pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', style: StyleSheet.absoluteFill },
    createElement(AgentBrowserView, { key: dataStoreId, dataStoreId, style: StyleSheet.absoluteFill }),
  )
}
