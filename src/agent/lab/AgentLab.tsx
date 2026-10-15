import { useCallback, useEffect, useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Button } from 'heroui-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { AgentBrowserModule, AgentBrowserView } from '../../../modules/agent-browser'
import { useChatContext } from '../../components/chat/ChatProvider'
import { appLifecycle } from '../../lib/app-lifecycle'
import { createChatSocket } from '../../lib/chat/socket'
import type { ChatSocketOptions } from '../../lib/chat/stream/ChatSession'
import { DirectChatSession } from '../../lib/chat/stream/DirectChatSession'
import { createAgentBrowser } from '../browser/agentBrowser'
import { loadDataStoreId } from '../browser/dataStore'
import { LAB_BLOCKED_TEXT, labViewStore } from '../browser/lab'
import { createAgentClient, type AgentClient, type StartRequest } from '../client'
import { expoSqlPort } from '../client/expo-sql'
import { labAuth } from './lab-auth'
import { AGENT_LAB_DATA_STORE_KEY, LAB_LEDGER_SQL, autoStart, describeLedgerRows, labUiPort, loggedBrowser, openStart } from './lab-driver'

const AGENT_LAB_TITLE = 'Kyaloon agent lab'

const LAB_TAG = '[agent-lab]'
const LAB_ORIGIN = 'http://localhost:8787'
const LAB_USER_ID = 'agent-lab-user'
const LAB_CHAT_ID = 'a9e1c3f0-21d4-4b7e-9c58-2f6e0d4b7a21'
const LAB_DATABASE = 'kyaloon-agent-lab.db'
const CHECK_DATABASE = 'kyaloon-agent-lab-check.db'
const MAX_LOG_LINES = 200
const MAX_LINE_CHARS = 400
const LEDGER_POLL_MS = 1000

const CHECK_STATEMENTS = {
  drop: 'DROP TABLE IF EXISTS lab_check',
  create: 'CREATE TABLE lab_check (id TEXT PRIMARY KEY NOT NULL, value INTEGER NOT NULL) STRICT, WITHOUT ROWID',
  insert: "INSERT INTO lab_check (id, value) VALUES ('one', 1) ON CONFLICT DO NOTHING",
  version: 'SELECT sqlite_version() AS version',
} as const

const labSql = expoSqlPort(LAB_DATABASE)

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
  const { agent: productionAgent } = useChatContext()
  const blocked = productionAgent !== null
  const [dataStoreId, setDataStoreId] = useState<string | null>(null)
  const [lines, setLines] = useState<readonly string[]>([])
  const [rows, setRows] = useState<readonly string[]>([])
  const [generation, setGeneration] = useState(0)
  const clientRef = useRef<AgentClient | null>(null)
  const answered = useRef(new Set<string>())

  const write = useCallback((line: string) => {
    const clipped = clip(line)
    console.info(`${LAB_TAG} ${clipped}`)
    setLines((current) => [...current, clipped].slice(-MAX_LOG_LINES))
  }, [])

  useEffect(() => {
    void loadDataStoreId(SecureStore, AGENT_LAB_DATA_STORE_KEY, () => Crypto.randomUUID()).then(setDataStoreId)
  }, [])

  useEffect(() => {
    void sqliteSelfCheck().then(write, (error: unknown) => write(`sqlite self-check failed: ${String(error)}`))
  }, [write])

  const runStart = useCallback(
    (client: AgentClient, request: StartRequest, how: string) => {
      answered.current.add(request.toolUseId)
      write(`${how} start ${request.toolUseId} target ${request.targetId} settings ${JSON.stringify(request.settings)}`)
      void client.start(request).then((outcome) => {
        write(`start ${request.toolUseId} -> ${JSON.stringify(outcome)}`)
        if (outcome.kind === 'unavailable') answered.current.delete(request.toolUseId)
      })
    },
    [write],
  )

  useEffect(() => {
    if (blocked) {
      write('refused: a production agent exists. Sign out, or run a build without EXPO_PUBLIC_CHAT_API_URL.')
      return
    }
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
      agent: () => client,
    })
    const client = createAgentClient({
      userId: LAB_USER_ID,
      sql: labSql,
      browser: loggedBrowser(createAgentBrowser(AgentBrowserModule), write),
      lifecycle: appLifecycle,
      newId: () => Crypto.randomUUID(),
      now: Date.now,
      openChat: (chatId) => write(`openChat ${chatId}`),
      refresh: () => session.refreshAgent(),
      log: (event, fields) => write(`${event} ${JSON.stringify(fields)}`),
    })
    clientRef.current = client
    const detachUi = client.attachUi(labUiPort(write))

    let shown = ''
    const refreshRows = () => {
      labSql.all(LAB_LEDGER_SQL, [LAB_USER_ID]).then(
        (found) => {
          const described = describeLedgerRows(found)
          const text = described.join(' | ')
          if (text === shown) return
          shown = text
          setRows(described)
          write(`ledger ${described.length === 0 ? 'empty' : text}`)
        },
        () => undefined,
      )
    }

    const unsubscribe = client.subscribe(() => {
      const request = autoStart(LAB_CHAT_ID, client.task(LAB_CHAT_ID), answered.current)
      if (request !== null) {
        answered.current.add(request.toolUseId)
        queueMicrotask(() => runStart(client, request, 'auto'))
      }
    })

    session.preconnect()
    const poll = setInterval(refreshRows, LEDGER_POLL_MS)
    refreshRows()

    return () => {
      clearInterval(poll)
      unsubscribe()
      detachUi()
      session.close()
      clientRef.current = null
      void client.stop({ forget: false })
    }
  }, [blocked, generation, runStart, write])

  const start = () => {
    const client = clientRef.current
    const request = client === null ? null : openStart(LAB_CHAT_ID, client.task(LAB_CHAT_ID))
    if (client === null || request === null) {
      write('start: no open Start')
      return
    }
    runStart(client, request, 'manual')
  }

  const reset = () => {
    const client = clientRef.current
    write('reset: forget the lab user and make a new client')
    void (client === null ? Promise.resolve() : client.stop({ forget: true })).then(() => {
      answered.current.clear()
      setRows([])
      setGeneration((value) => value + 1)
    })
  }

  const viewStore = labViewStore(productionAgent, dataStoreId)
  return (
    <View style={{ flex: 1 }}>
      <Text style={{ padding: 12, fontSize: 17, fontWeight: '600' }}>{AGENT_LAB_TITLE}</Text>
      <View style={{ flex: 1 }}>{viewStore === null ? null : <AgentBrowserView dataStoreId={viewStore} style={{ flex: 1 }} />}</View>
      <View style={{ flex: 1, padding: 12, gap: 8 }}>
        {blocked ? <Text style={{ color: 'red' }}>{LAB_BLOCKED_TEXT}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Button onPress={start} isDisabled={blocked}>
            <Button.Label>Start</Button.Label>
          </Button>
          <Button onPress={reset} isDisabled={blocked}>
            <Button.Label>Reset lab data</Button.Label>
          </Button>
        </View>
        <Text style={{ fontSize: 12, fontWeight: '600' }}>Ledger of {LAB_USER_ID}</Text>
        {rows.length === 0 ? (
          <Text style={{ fontSize: 11, fontFamily: 'Menlo' }}>no rows</Text>
        ) : (
          rows.map((row) => (
            <Text key={row} selectable style={{ fontSize: 11, fontFamily: 'Menlo' }}>
              {row}
            </Text>
          ))
        )}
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
