// Node 12: the native agent browser (Swift, modules/agent-browser/ios).
// App code uses the typed client in src/agent/browser/agentBrowser.ts, not these raw methods.
import { requireNativeModule, requireNativeView } from 'expo'
import type { ViewProps } from 'react-native'
import type { AgentBrowserNative } from '../../src/agent/browser/agentBrowser'

export interface AgentBrowserNativeModule extends AgentBrowserNative {
  /** Gives control back to the agent. Returns the mode envelope. */
  resume(): Promise<string>
  timeSignals(json: string): Promise<string>
  addListener(event: 'onModeChange', listener: (event: { mode: string }) => void): { remove(): void }
  /** After the web content process dies. `reloaded` is false on a checkout or payment page (owner decision, 2026-10-05). */
  addListener(event: 'onProcessTerminated', listener: (event: { reloaded: boolean }) => void): { remove(): void }
}

export const AgentBrowserModule = requireNativeModule<AgentBrowserNativeModule>('AgentBrowser')

export type AgentBrowserViewProps = ViewProps & {
  /** A random UUID from SecureStore (src/agent/browser/dataStore.ts). Never the auth user ID. */
  dataStoreId: string
}

export const AgentBrowserView = requireNativeView<AgentBrowserViewProps>('AgentBrowser')
