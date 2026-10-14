import { useCallback, useEffect, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Button } from 'heroui-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { AgentBrowserView } from '../../../modules/agent-browser'
import { appLifecycle } from '../../lib/app-lifecycle'
import { createChatSocket } from '../../lib/chat/socket'
import type { ChatSocketOptions } from '../../lib/chat/stream/ChatSession'
import { DirectChatSession } from '../../lib/chat/stream/DirectChatSession'
import { loadDataStoreId } from '../browser/dataStore'
import { expoSqlPort } from '../client/expo-sql'
import { labAuth } from './lab-auth'

export const AGENT_LAB_TITLE = 'Kyaloon agent lab'

const LAB_ORIGIN = 'http://localhost:8787'
const LAB_USER_ID = 'agent-lab-user'
const LAB_CHAT_ID = 'a9e1c3f0-21d4-4b7e-9c58-2f6e0d4b7a21'
const CHECK_DATABASE = 'kyaloon-agent-lab-check.db'
const MAX_LOG_LINES = 200
const MAX_LINE_CHARS = 400

const CHECK_STATEMENTS = {
  drop: 'DROP TABLE IF EXISTS lab_check',
  create: 'CREATE TABLE lab_check (id TEXT PRIMARY KEY NOT NULL, value INTEGER NOT NULL) STRICT, WITHOUT ROWID',
  insert: "INSERT INTO lab_check (id, value) VALUES ('one', 1) ON CONFLICT DO NOTHING",
  version: 'SELECT sqlite_version() AS version',
} as const

function clip(text: string): string {
  return text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}…` : text
}

async function sqliteSelfCheck(): Promise<string> {
  const sql = expoSqlPort(CHECK_DATABASE)
  await sql.run(CHECK_STATEMENTS.drop)
  await sql.run(CHECK_STATEMENTS.create)
  const first = await sql.run(CHECK_STATEMENTS.insert)
  const second = await sql.run(CHECK_STATEMENTS.insert)
  const rows = await sql.all(CHECK_STATEMENTS.version)
  return `sqlite self-check: changes ${first.changes} then ${second.changes}, version ${String(rows[0]?.['version'])}`
}

function tappedSocket(write: (line: string) => void) {
  return (url: string, protocols?: string | string[], options?: ChatSocketOptions): WebSocket => {
    const socket = createChatSocket(url, protocols, options)
    const send = socket.send.bind(socket)
    socket.send = (data) => {
      write(`out ${String(data)}`)
      send(data)
    }
    socket.addEventListener('message', (event) => write(`in ${String(event.data)}`))
    socket.addEventListener('close', (event) => write(`close ${event.code} ${event.reason}`))
    return socket
  }
}

export default function AgentLab() {
  const [dataStoreId, setDataStoreId] = useState<string | null>(null)
  const [lines, setLines] = useState<readonly string[]>([])

  const write = useCallback((line: string) => {
    setLines((current) => [...current, clip(line)].slice(-MAX_LOG_LINES))
  }, [])

  useEffect(() => {
    void loadDataStoreId(SecureStore, () => Crypto.randomUUID()).then(setDataStoreId)
  }, [])

  useEffect(() => {
    const session = new DirectChatSession({
      origin: LAB_ORIGIN,
      chatId: LAB_CHAT_ID,
      userId: LAB_USER_ID,
      auth: labAuth(Date.now),
      createWebSocket: tappedSocket(write),
      makeTurnId: () => Crypto.randomUUID(),
      fetchResumeSeq: async () => 0,
      lifecycle: appLifecycle,
      log: (event, fields) => write(`${event} ${JSON.stringify(fields)}`),
    })
    session.preconnect()
    return () => session.close()
  }, [write])

  const selfCheck = () => {
    void sqliteSelfCheck().then(write, (error: unknown) => write(`sqlite self-check failed: ${String(error)}`))
  }

  return (
    <View style={{ flex: 1 }}>
      <Text style={{ padding: 12, fontSize: 17, fontWeight: '600' }}>{AGENT_LAB_TITLE}</Text>
      <View style={{ flex: 1 }}>{dataStoreId === null ? null : <AgentBrowserView dataStoreId={dataStoreId} style={{ flex: 1 }} />}</View>
      <View style={{ flex: 1, padding: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Button onPress={selfCheck}>
            <Button.Label>SQLite self-check</Button.Label>
          </Button>
        </View>
        <ScrollView style={{ flex: 1 }}>
          {lines.map((line, index) => (
            <Text key={index} selectable style={{ fontSize: 11, fontFamily: 'Menlo', marginBottom: 4 }}>
              {line}
            </Text>
          ))}
        </ScrollView>
      </View>
    </View>
  )
}
