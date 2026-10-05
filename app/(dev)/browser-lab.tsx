// Node 12 developer screen (spec section 12). Development builds only.
// Open it with: xcrun simctl openurl kyaloon-agent-browser kyaloon://browser-lab
import { useEffect, useMemo, useState } from 'react'
import { ScrollView, Text, TextInput, View } from 'react-native'
import { Redirect } from 'expo-router'
import { Button } from 'heroui-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import type { NativeTaskContext } from '../../src/agent/agent-contracts'
import { AgentBrowserError, createAgentBrowser } from '../../src/agent/browser/agentBrowser'
import { loadDataStoreId } from '../../src/agent/browser/dataStore'
import { buildLabContext, labTaskId, parseLabStep } from '../../src/agent/browser/lab'
import { AgentBrowserModule, AgentBrowserView } from '../../modules/agent-browser'

export default function BrowserLab() {
  const [dataStoreId, setDataStoreId] = useState<string | null>(null)
  const [url, setUrl] = useState('https://blinkit.com/')
  const [actions, setActions] = useState('[{"type":"go_back"}]')
  const [context, setContext] = useState<NativeTaskContext | null>(null)
  const [mode, setMode] = useState('agent')
  const [output, setOutput] = useState('')
  const browser = useMemo(() => createAgentBrowser(AgentBrowserModule), [])

  useEffect(() => {
    void loadDataStoreId(SecureStore, () => Crypto.randomUUID()).then(setDataStoreId)
    const modeSubscription = AgentBrowserModule.addListener('onModeChange', (event) => setMode(event.mode))
    const processSubscription = AgentBrowserModule.addListener('onProcessTerminated', (event) =>
      setOutput(`The web content process died. Reloaded: ${String(event.reloaded)}`),
    )
    return () => {
      modeSubscription.remove()
      processSubscription.remove()
    }
  }, [])

  if (!__DEV__) return <Redirect href="/" />

  async function run(label: string, body: () => Promise<unknown>) {
    try {
      setOutput(`${label}\n${JSON.stringify(await body(), null, 2)}`)
    } catch (error) {
      setOutput(`${label}\nerror: ${error instanceof AgentBrowserError ? error.code : String(error)}`)
    }
  }

  async function configureAndLoad() {
    const next = buildLabContext(url, { taskId: labTaskId(Math.random), executorId: Crypto.randomUUID() })
    if (next === null) {
      setOutput('Enter an https URL.')
      return
    }
    setContext(next)
    await run('configureTask + loadUrl', async () => {
      await browser.configureTask(next)
      const target = next.spec.targets[0]
      return browser.loadUrl({ task_id: next.task_id, request_id: Crypto.randomUUID(), url: target?.url ?? url, deadline_ms: 30000 })
    })
  }

  async function step() {
    if (context === null) {
      setOutput('Configure a task first.')
      return
    }
    const parsed = parseLabStep(actions, { taskId: context.task_id, toolUseId: `lab_${Date.now()}` })
    if (!parsed.ok) {
      setOutput(parsed.error)
      return
    }
    await run('step', () => browser.step(parsed.request))
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>{dataStoreId === null ? null : <AgentBrowserView dataStoreId={dataStoreId} style={{ flex: 1 }} />}</View>
      <ScrollView style={{ flex: 1, padding: 12 }} keyboardShouldPersistTaps="handled">
        <Text>Mode: {mode}</Text>
        <TextInput value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} style={{ borderWidth: 1, padding: 8, marginVertical: 6 }} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Button onPress={() => void configureAndLoad()}><Button.Label>Configure + load</Button.Label></Button>
          <Button onPress={() => context && void run('observe', () => browser.observe({ task_id: context.task_id, max_chars: 16000, deadline_ms: 3000 }))}>
            <Button.Label>Observe</Button.Label>
          </Button>
          <Button onPress={() => void run('resume', async () => AgentBrowserModule.resume())}><Button.Label>Resume agent</Button.Label></Button>
        </View>
        <TextInput value={actions} onChangeText={setActions} multiline autoCapitalize="none" autoCorrect={false} style={{ borderWidth: 1, padding: 8, marginVertical: 6, minHeight: 60 }} />
        <Button onPress={() => void step()}><Button.Label>Step</Button.Label></Button>
        <Text selectable style={{ fontFamily: 'Menlo', fontSize: 11, marginTop: 8 }}>{output}</Text>
      </ScrollView>
    </View>
  )
}
