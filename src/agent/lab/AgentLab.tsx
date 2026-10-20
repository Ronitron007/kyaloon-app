import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { ScrollView, Text, View, useWindowDimensions } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { Button } from 'heroui-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AgentBrowserModule, AgentBrowserView } from '../../../modules/agent-browser'
import { AgentBrowserLayer } from '../../components/agent/AgentBrowserLayer'
import { AgentUiProvider, useAgentUiDispatch, useAgentUiState } from '../../components/agent/AgentUiProvider'
import { PageReturnBar } from '../../components/agent/PageReturnBar'
import { StepFeed, WatchTarget } from '../../components/agent/RunScreen'
import { StartCard } from '../../components/agent/StartCard'
import { presentationOf, watchTargetOf, type UiAction } from '../../components/agent/agent-ui-model'
import { createAgentUiStore, type AgentUiStore } from '../../components/agent/agent-ui-store'
import { consentStoreOf } from '../../components/agent/consent-notice'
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
const LAB_DEFAULT_PORT = 8787
const LAB_PORT_TEXT = /^\d{1,5}$/
const LAB_USER_ID = 'agent-lab-user'
const LAB_CHAT_ID = 'a9e1c3f0-21d4-4b7e-9c58-2f6e0d4b7a21'
const LAB_OTHER_CHAT_ID = '3f2b8d61-7c4e-4a19-b5d0-8e6a1c9f4b37'
const LAB_CHAT_IDS = [LAB_CHAT_ID, LAB_OTHER_CHAT_ID]
const LAB_DATABASE = 'kyaloon-agent-lab.db'
const CHECK_DATABASE = 'kyaloon-agent-lab-check.db'
const MAX_LOG_LINES = 200
const MAX_LINE_CHARS = 400
const LEDGER_POLL_MS = 1000
const LAB_VIEW_FRACTION = 0.55

const CHECK_STATEMENTS = {
  drop: 'DROP TABLE IF EXISTS lab_check',
  create: 'CREATE TABLE lab_check (id TEXT PRIMARY KEY NOT NULL, value INTEGER NOT NULL) STRICT, WITHOUT ROWID',
  insert: "INSERT INTO lab_check (id, value) VALUES ('one', 1) ON CONFLICT DO NOTHING",
  version: 'SELECT sqlite_version() AS version',
} as const

const labSql = expoSqlPort(LAB_DATABASE)

function labOrigin(port: string | undefined): string {
  const value = port !== undefined && LAB_PORT_TEXT.test(port) ? Number(port) : LAB_DEFAULT_PORT
  return `http://localhost:${value >= 1 && value <= 65535 ? value : LAB_DEFAULT_PORT}`
}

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

function labStore(client: AgentClient, write: (line: string) => void): AgentUiStore {
  const route = (action: UiAction) => queueMicrotask(() => store.dispatch(action))
  const store = createAgentUiStore({
    agent: client,
    native: AgentBrowserModule,
    consent: consentStoreOf(SecureStore),
    debug: true,
    now: Date.now,
    openRun: (chatId) => {
      write(`openRun ${chatId}`)
      route({ type: 'route_focused', chatId })
    },
    backToChat: () => {
      write('backToChat')
      route({ type: 'route_blurred', chatId: LAB_CHAT_ID })
    },
    log: (event, fields) => write(`${event} ${JSON.stringify(fields)}`),
  })
  store.setChats(LAB_CHAT_IDS, LAB_CHAT_ID)
  store.dispatch({ type: 'route_focused', chatId: LAB_CHAT_ID })
  return store
}

function LabNode22Panel({ activeChatId, onToggleChat }: { readonly activeChatId: string; readonly onToggleChat: () => void }): ReactElement {
  const state = useAgentUiState()
  const dispatch = useAgentUiDispatch()
  const pending = state?.chats.get(LAB_CHAT_ID)?.task?.pending ?? null
  const openId = pending !== null && pending.phase === 'start' ? pending.tool_use_id : null
  const routed = state?.route === LAB_CHAT_ID
  const [startId, setStartId] = useState<string | null>(null)
  useEffect(() => {
    if (openId !== null) setStartId(openId)
  }, [openId])
  const toggleRoute = () => dispatch(routed ? { type: 'route_blurred', chatId: LAB_CHAT_ID } : { type: 'route_focused', chatId: LAB_CHAT_ID })
  return (
    <View style={{ gap: 8 }}>
      <Button onPress={toggleRoute}>
        <Button.Label>{routed ? 'Route: run screen' : 'Route: chat'}</Button.Label>
      </Button>
      <Button onPress={onToggleChat}>
        <Button.Label>{activeChatId === LAB_CHAT_ID ? 'Chat: task chat' : 'Chat: other chat'}</Button.Label>
      </Button>
      {startId === null ? null : <StartCard chatId={LAB_CHAT_ID} toolUseId={startId} decoded={null} />}
      <PageReturnBar activeChatId={activeChatId} />
      <StepFeed chatId={LAB_CHAT_ID} />
    </View>
  )
}

function LabWatchTarget(): ReactElement | null {
  const state = useAgentUiState()
  if (state === null || presentationOf(state).kind !== 'watch') return null
  return <WatchTarget enabled={watchTargetOf(state, LAB_CHAT_ID).enabled} />
}

export default function AgentLab() {
  const { agent: productionAgent } = useChatContext()
  const blocked = productionAgent !== null
  const { ui, port } = useLocalSearchParams<{ ui?: string; port?: string }>()
  const origin = labOrigin(port)
  const [dataStoreId, setDataStoreId] = useState<string | null>(null)
  const [lines, setLines] = useState<readonly string[]>([])
  const [rows, setRows] = useState<readonly string[]>([])
  const [generation, setGeneration] = useState(0)
  const [node22, setNode22] = useState(ui === 'node22')
  const [store, setStore] = useState<AgentUiStore | null>(null)
  const [activeChatId, setActiveChatId] = useState(LAB_CHAT_ID)
  const screen = useWindowDimensions()
  const insets = useSafeAreaInsets()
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
      origin,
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
    const node22Store = node22 ? labStore(client, write) : null
    const detachUi = node22Store === null ? client.attachUi(labUiPort(write)) : () => node22Store.dispose()
    setStore(node22Store)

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

    const unsubscribe =
      node22Store !== null
        ? () => undefined
        : client.subscribe(() => {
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
      setStore(null)
      session.close()
      clientRef.current = null
      void client.stop({ forget: false })
    }
  }, [blocked, generation, node22, origin, runStart, write])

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

  const toggleNode22 = () => {
    const client = clientRef.current
    const next = !node22
    write(`node 22 UI ${next ? 'on' : 'off'}: make a new client`)
    void (client === null ? Promise.resolve() : client.stop({ forget: false })).then(() => setNode22(next))
  }

  const viewStore = labViewStore(productionAgent, dataStoreId)
  const openLabChat = useCallback(
    (chatId: string) => {
      write(`openChat ${chatId}`)
      setActiveChatId(chatId)
    },
    [write],
  )
  const toggleChat = () => {
    const next = activeChatId === LAB_CHAT_ID ? LAB_OTHER_CHAT_ID : LAB_CHAT_ID
    write(`active chat ${next}`)
    setActiveChatId(next)
  }

  useEffect(() => {
    store?.setChats(LAB_CHAT_IDS, activeChatId)
  }, [store, activeChatId])
  const labBack = useCallback(() => store?.dispatch({ type: 'route_blurred', chatId: LAB_CHAT_ID }), [store])

  return (
    <View style={{ flex: 1 }}>
      <AgentUiProvider store={store} openChat={openLabChat}>
        <View style={{ height: insets.top + Math.round((screen.height - insets.top) * LAB_VIEW_FRACTION), paddingTop: insets.top }}>
          <Text style={{ padding: 12, fontSize: 17, fontWeight: '600' }}>{AGENT_LAB_TITLE}</Text>
          {node22 || viewStore === null ? null : <AgentBrowserView dataStoreId={viewStore} style={{ flex: 1 }} />}
        </View>
        <View style={{ flex: 1, padding: 12, gap: 8 }}>
          {blocked ? <Text style={{ color: 'red' }}>{LAB_BLOCKED_TEXT}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Button onPress={start} isDisabled={blocked || node22}>
              <Button.Label>Start</Button.Label>
            </Button>
            <Button onPress={reset} isDisabled={blocked}>
              <Button.Label>Reset lab data</Button.Label>
            </Button>
            <Button onPress={toggleNode22} isDisabled={blocked}>
              <Button.Label>{node22 ? 'Node 22 UI: on' : 'Node 22 UI: off'}</Button.Label>
            </Button>
          </View>
          {store === null ? null : (
            <ScrollView style={{ flex: 1 }}>
              <LabNode22Panel activeChatId={activeChatId} onToggleChat={toggleChat} />
            </ScrollView>
          )}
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
        {node22 ? <LabWatchTarget /> : null}
        {node22 ? <AgentBrowserLayer userId={blocked ? null : LAB_USER_ID} onBack={labBack} /> : null}
      </AgentUiProvider>
    </View>
  )
}
