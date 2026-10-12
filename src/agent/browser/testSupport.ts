import { AgentBrowserError } from './agentBrowser'

const golden = import.meta.glob<string>('../../../modules/agent-browser/golden/*.json', { eager: true, import: 'default', query: '?raw' })

export function goldenText(file: string): string {
  const text = golden[`../../../modules/agent-browser/golden/${file}`]
  if (text === undefined) throw new Error(`modules/agent-browser/golden has no ${file}`)
  return text.trim()
}

export function codeOf(promise: Promise<unknown>): Promise<string> {
  return promise.then(
    () => 'resolved',
    (error: unknown) => (error instanceof AgentBrowserError ? error.code : 'other'),
  )
}
