import { Redirect } from 'expo-router'

type AgentLabModule = typeof import('../../src/agent/lab/AgentLab')

export default function AgentLabRoute() {
  if (__DEV__) {
    const lab: AgentLabModule = require('../../src/agent/lab/AgentLab')
    const AgentLab = lab.default
    return <AgentLab />
  }
  return <Redirect href="/" />
}
