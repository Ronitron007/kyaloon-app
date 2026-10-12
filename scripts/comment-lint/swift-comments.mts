import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'
import type { Comment } from './languages.mts'

const maxWorkers = Math.max(1, availableParallelism() - 1)
const waiting: Array<() => void> = []
let running = 0

const takeSlot = async (): Promise<void> => {
  while (running >= maxWorkers) await new Promise<void>((resolve) => waiting.push(resolve))
  running += 1
}

const freeSlot = (): void => {
  running -= 1
  waiting.shift()?.()
}

const parseInWorker = (source: string): Promise<Comment[]> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./swift-parse-worker.mts', import.meta.url), { workerData: source })
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', (code) => reject(new Error(`The Swift parser worker stopped with code ${code} and no result.`)))
  })

export async function swiftComments(source: string): Promise<Comment[]> {
  await takeSlot()
  try {
    return await parseInWorker(source)
  } finally {
    freeSlot()
  }
}
