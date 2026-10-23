import { requireNativeModule, requireNativeView } from 'expo'
import type { ViewProps } from 'react-native'
import type { AgentBrowserModeNative, AgentBrowserNative, ExternalAppEvent, ModeChangeEvent, NavBlockedEvent } from '../../src/agent/browser/agentBrowser'

export interface AgentBrowserNativeModule extends AgentBrowserNative, AgentBrowserModeNative {
  timeSignals(json: string): Promise<string>
  addListener(event: 'onModeChange', listener: (event: ModeChangeEvent) => void): { remove(): void }
  addListener(event: 'onProcessTerminated', listener: (event: { reloaded: boolean }) => void): { remove(): void }
  addListener(event: 'onExternalApp', listener: (event: ExternalAppEvent) => void): { remove(): void }
  addListener(event: 'onNavBlocked', listener: (event: NavBlockedEvent) => void): { remove(): void }
}

export const AgentBrowserModule = requireNativeModule<AgentBrowserNativeModule>('AgentBrowser')

export type AgentBrowserViewProps = ViewProps & {
  dataStoreId: string
}

export const AgentBrowserView = requireNativeView<AgentBrowserViewProps>('AgentBrowser')
