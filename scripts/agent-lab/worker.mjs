import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { WebSocketServer } from 'ws'

const HOST = '127.0.0.1'
const DEFAULT_PORT = 8787
const PORT = portOf(process.env.LAB_PORT)
const PATH = '/v1/chat/ws'
const NOT_OWNER = 4403
const INTERNAL = 1011

function portOf(text) {
  if (text === undefined || text === '') return DEFAULT_PORT
  const port = Number(text)
  if (Number.isInteger(port) && port >= 1 && port <= 65535) return port
  console.error(`LAB_PORT must be a port number from 1 to 65535, not "${text}"`)
  process.exit(2)
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const entry = join(root, 'src', 'agent', 'client', 'testing', 'lab-worker.ts')

const bundle = await build({ entryPoints: [entry], platform: 'node', format: 'esm', bundle: true, write: false, logLevel: 'warning' })
const file = join(tmpdir(), `kyaloon-agent-lab-worker-${process.pid}.mjs`)
writeFileSync(file, bundle.outputFiles[0].text)
const { createLabWorker, LAB_USAGE_LINES } = await import(pathToFileURL(file).href)

const print = (entry) => console.log(JSON.stringify({ at: Date.now(), ...entry }))
const sockets = new Map()
let lab = null

const deliver = (out) => {
  for (const item of out) sockets.get(item.connectionId)?.send(JSON.stringify(item.frame))
  for (const [connectionId, socket] of sockets) {
    const code = lab.closeCode(connectionId)
    if (code !== null) socket.close(code)
  }
}

const server = new WebSocketServer({ host: HOST, port: PORT, path: PATH })

server.on('connection', (socket, request) => {
  const chatId = new URL(request.url ?? PATH, `ws://localhost:${PORT}`).searchParams.get('chat_id')
  if (chatId === null) {
    print({ refused: 'no chat_id' })
    socket.close(NOT_OWNER, 'chat not available')
    return
  }
  lab ??= createLabWorker({ chatId, newId: randomUUID, now: Date.now, random: Math.random, log: (line) => console.log(line) })
  if (chatId !== lab.chatId) {
    print({ refused: chatId, serves: lab.chatId })
    socket.close(NOT_OWNER, 'chat not available')
    return
  }
  let ready
  try {
    ready = lab.connect()
  } catch (error) {
    print({ refused: chatId, error: String(error) })
    socket.close(INTERNAL, 'connection refused')
    return
  }
  const connectionId = ready.connectionId
  sockets.set(connectionId, socket)
  socket.send(JSON.stringify(ready.frame))
  socket.on('message', (data) => {
    try {
      deliver(lab.receive(connectionId, data.toString()))
    } catch (error) {
      print({ connection_id: connectionId, error: String(error) })
      socket.close(INTERNAL, 'lab worker error')
    }
  })
  socket.on('close', (code) => {
    sockets.delete(connectionId)
    lab.disconnect(connectionId)
    print({ connection_id: connectionId, close: code })
  })
})

server.on('listening', () => {
  console.log(`agent lab worker listening on ws://${HOST}:${PORT}${PATH}`)
  console.log(`commands: ${LAB_USAGE_LINES.join(', ')}`)
})

createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim() === '') return
  if (lab === null) {
    print({ command: line.trim(), error: 'no app has connected yet' })
    return
  }
  deliver(lab.command(line))
})
