import { useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, Text, TextInput, View } from 'react-native'
import { Redirect } from 'expo-router'
import { Button, Input, Label, TagGroup, TextField } from 'heroui-native'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { BROWSER_ACTION_CONTRACTS, type ActionType, type NativeTaskContext } from '../../src/agent/agent-contracts'
import { AgentBrowserError, createAgentBrowser, readChoreReply } from '../../src/agent/browser/agentBrowser'
import { BROWSER_LAB_DATA_STORE_KEY, loadDataStoreId } from '../../src/agent/browser/dataStore'
import {
  buildLabContext,
  buildLabStep,
  describeChoreRead,
  describeExternalApp,
  describeNavBlocked,
  describeNativeTiming,
  describeTiming,
  isRuntimeSnapshot,
  LAB_BLOCKED_TEXT,
  labActionForm,
  labObserveRequest,
  labTaskId,
  labViewStore,
  parseLabStep,
  prettyJson,
  recordReplies,
  timeCalls,
  timeNativeSignals,
  type LabField,
  type LabIds,
  type LabStep,
} from '../../src/agent/browser/lab'
import { AgentBrowserModule, AgentBrowserView } from '../../modules/agent-browser'
import { useChatContext } from '../../src/components/chat/ChatProvider'

const OBSERVE_RUNS = 30
const NATIVE_CALL_RUNS = 500

export default function BrowserLab() {
  const { agent: productionAgent } = useChatContext()
  const [dataStoreId, setDataStoreId] = useState<string | null>(null)
  const [url, setUrl] = useState('https://blinkit.com/')
  const [actions, setActions] = useState('[{"type":"go_back"}]')
  const [actionType, setActionType] = useState<ActionType>('click')
  const [values, setValues] = useState<Record<string, string>>({})
  const [context, setContext] = useState<NativeTaskContext | null>(null)
  const [mode, setMode] = useState('agent')
  const [output, setOutput] = useState('')
  const lastReply = useRef('')
  const browser = useMemo(
    () =>
      createAgentBrowser(
        recordReplies(AgentBrowserModule, (text) => {
          lastReply.current = text
        }),
      ),
    [],
  )
  const form = useMemo(() => labActionForm(actionType), [actionType])

  useEffect(() => {
    void loadDataStoreId(SecureStore, BROWSER_LAB_DATA_STORE_KEY, () => Crypto.randomUUID()).then(setDataStoreId)
    const modeSubscription = AgentBrowserModule.addListener('onModeChange', (event) => setMode(event.mode))
    const processSubscription = AgentBrowserModule.addListener('onProcessTerminated', (event) =>
      setOutput(`The web content process died. Reloaded: ${String(event.reloaded)}`),
    )
    const externalAppSubscription = AgentBrowserModule.addListener('onExternalApp', (event) =>
      setOutput((text) => (text === '' ? describeExternalApp(event) : `${text}\n${describeExternalApp(event)}`)),
    )
    const navBlockedSubscription = AgentBrowserModule.addListener('onNavBlocked', (event) =>
      setOutput((text) => (text === '' ? describeNavBlocked(event) : `${text}\n${describeNavBlocked(event)}`)),
    )
    return () => {
      modeSubscription.remove()
      processSubscription.remove()
      externalAppSubscription.remove()
      navBlockedSubscription.remove()
    }
  }, [])

  if (!__DEV__) return <Redirect href="/" />
  const viewStore = labViewStore(productionAgent, dataStoreId)
  if (productionAgent !== null) return <Text style={{ padding: 12, color: 'red' }}>{LAB_BLOCKED_TEXT}</Text>

  async function run(head: string, body: () => Promise<string[]>) {
    lastReply.current = ''
    const sections = await body().then(
      (parts) => [head, ...parts],
      (error: unknown) => [`${head}\nerror: ${error instanceof AgentBrowserError ? error.code : String(error)}`],
    )
    if (lastReply.current !== '') sections.push(`raw reply:\n${prettyJson(lastReply.current)}`)
    setOutput(sections.join('\n\n'))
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
      const reply = await browser.loadUrl({ task_id: next.task_id, request_id: Crypto.randomUUID(), url: target?.url ?? url, deadline_ms: 30000 })
      return [`observation:\n${reply.page.observation}`]
    })
  }

  async function step(build: (ids: LabIds) => LabStep) {
    if (context === null) {
      setOutput('Configure a task first.')
      return
    }
    const built = build({ taskId: context.task_id, toolUseId: `lab_${Date.now()}` })
    if (!built.ok) {
      setOutput(built.error)
      return
    }
    await run(`step ${JSON.stringify(built.request.actions)}`, async () => {
      const reply = await browser.step(built.request)
      return [`results: ${JSON.stringify(reply.results)}`, `timings: ${JSON.stringify(reply.timings)}`, `observation:\n${reply.page.observation}`]
    })
  }

  async function time(head: string, runs: number, call: () => Promise<boolean>) {
    setOutput(`${head}: running`)
    setOutput(describeTiming(head, await timeCalls(runs, call, () => performance.now())))
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>{viewStore === null ? null : <AgentBrowserView dataStoreId={viewStore} style={{ flex: 1 }} />}</View>
      <ScrollView style={{ flex: 1, padding: 12 }} keyboardShouldPersistTaps="handled">
        <Text>Mode: {mode}</Text>
        <TextInput value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} style={{ borderWidth: 1, padding: 8, marginVertical: 6 }} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Button onPress={() => void configureAndLoad()}><Button.Label>Configure + load</Button.Label></Button>
          <Button
            onPress={() =>
              context && void run('observe', async () => [`observation:\n${(await browser.observe(labObserveRequest(context.task_id))).observation}`])
            }
          >
            <Button.Label>Observe</Button.Label>
          </Button>
          <Button onPress={() => void run('resume', async () => [`raw reply:\n${prettyJson(await AgentBrowserModule.resume())}`])}>
            <Button.Label>Resume agent</Button.Label>
          </Button>
          <Button
            onPress={() =>
              void run('readChore', async () => {
                const text = await AgentBrowserModule.readChore()
                return [describeChoreRead(readChoreReply(text)), `raw reply:\n${prettyJson(text)}`]
              })
            }
          >
            <Button.Label>Read chore</Button.Label>
          </Button>
        </View>
        <TagGroup
          size="sm"
          selectionMode="single"
          selectedKeys={[actionType]}
          onSelectionChange={(keys) => {
            const row = BROWSER_ACTION_CONTRACTS.find((contract) => keys.has(contract.type))
            if (row !== undefined) setActionType(row.type)
          }}
          style={{ marginVertical: 8 }}
        >
          <TagGroup.List>
            {BROWSER_ACTION_CONTRACTS.map((contract) => (
              <TagGroup.Item key={contract.type} id={contract.type}>
                {contract.type}
              </TagGroup.Item>
            ))}
          </TagGroup.List>
        </TagGroup>
        {form.fields.map((field) => (
          <LabFieldInput
            key={field.name}
            field={field}
            value={values[field.name] ?? ''}
            onChange={(value) => setValues((current) => ({ ...current, [field.name]: value }))}
          />
        ))}
        <Button onPress={() => void step((ids) => buildLabStep(form, values, ids))}><Button.Label>{`Run ${actionType}`}</Button.Label></Button>
        <TextInput value={actions} onChangeText={setActions} multiline autoCapitalize="none" autoCorrect={false} style={{ borderWidth: 1, padding: 8, marginVertical: 6, minHeight: 60 }} />
        <Button onPress={() => void step((ids) => parseLabStep(actions, ids))}><Button.Label>Step</Button.Label></Button>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
          <Button
            onPress={() =>
              context &&
              void time(`observe x${OBSERVE_RUNS}`, OBSERVE_RUNS, async () => isRuntimeSnapshot(await browser.observe(labObserveRequest(context.task_id))))
            }
          >
            <Button.Label>{`Time observe x${OBSERVE_RUNS}`}</Button.Label>
          </Button>
          <Button
            onPress={() =>
              void time(`getMode x${NATIVE_CALL_RUNS}`, NATIVE_CALL_RUNS, async () => {
                await browser.getMode()
                return true
              })
            }
          >
            <Button.Label>{`Time getMode x${NATIVE_CALL_RUNS}`}</Button.Label>
          </Button>
          <Button
            onPress={() =>
              void run('timeSignals', async () => [
                describeNativeTiming(`signals x${NATIVE_CALL_RUNS} inside Swift`, await timeNativeSignals(AgentBrowserModule, NATIVE_CALL_RUNS)),
              ])
            }
          >
            <Button.Label>{`Time signals x${NATIVE_CALL_RUNS}`}</Button.Label>
          </Button>
        </View>
        <Text selectable style={{ fontFamily: 'Menlo', fontSize: 11, marginTop: 8 }}>{output}</Text>
      </ScrollView>
    </View>
  )
}

function LabFieldInput({ field, value, onChange }: { field: LabField; value: string; onChange: (value: string) => void }) {
  const { input } = field
  if (input.kind === 'choice') {
    return (
      <View style={{ gap: 4, marginVertical: 4 }}>
        <Label isRequired={field.required}>{field.name}</Label>
        <TagGroup size="sm" selectionMode="single" selectedKeys={value === '' ? [] : [value]} onSelectionChange={(keys) => onChange(Array.from(keys, String)[0] ?? '')}>
          <TagGroup.List>
            {input.values.map((choice) => (
              <TagGroup.Item key={String(choice)} id={String(choice)}>
                {String(choice)}
              </TagGroup.Item>
            ))}
          </TagGroup.List>
        </TagGroup>
      </View>
    )
  }
  return (
    <TextField isRequired={field.required} style={{ marginVertical: 4 }}>
      <Label>{field.name}</Label>
      <Input
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={input.kind === 'number' ? 'numbers-and-punctuation' : 'default'}
        placeholder={input.kind === 'json' ? 'JSON' : undefined}
      />
    </TextField>
  )
}
