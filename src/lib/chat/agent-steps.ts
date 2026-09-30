import type { AgentActivityEvent, ToolProgressEvent } from './stream/events'

export type AgentStepStatus = 'running' | 'complete' | 'error'

export interface AgentStep {
  tool_use_id: string
  source: 'worker' | 'proxy'
  name: string
  label: string
  status: AgentStepStatus
  startedAt?: number
  completedAt?: number
}

export interface AgentStepsContent {
  steps: AgentStep[]
}

/**
 * Data tools the proxy executes. The browser never sees their tool_use frames
 * live; history can still contain them, and those blocks collapse into steps.
 * The set matches api/src/chat/workerProxy.ts WORKER_PROXY_DATA_TOOLS.
 */
export const PROXY_TOOL_LABELS: Record<string, string> = {
  search_products: 'Searching products',
  recommend_stack: 'Building your stack',
  qc_deliverable_products: 'Checking quick-delivery options',
  get_product_detail: 'Opening product details',
  compare_products: 'Comparing products',
}

export const PROXY_DATA_TOOLS = new Set(Object.keys(PROXY_TOOL_LABELS))

export function labelForProxyTool(name: string): string {
  return PROXY_TOOL_LABELS[name] ?? name
}

export function normalizeToolProgressStatus(status: ToolProgressEvent['status']): AgentStepStatus {
  if (status === 'complete' || status === 'error') return status
  return 'running'
}

export function stepFromToolProgress(event: ToolProgressEvent): AgentStep {
  return {
    tool_use_id: event.tool_use_id,
    source: 'proxy',
    name: event.name,
    label: labelForProxyTool(event.name),
    status: normalizeToolProgressStatus(event.status),
  }
}

export function stepFromAgentActivity(event: AgentActivityEvent): AgentStep {
  return {
    tool_use_id: event.tool_use_id,
    source: 'worker',
    name: event.name,
    label: event.label,
    status: event.status,
  }
}

function isTerminal(status: AgentStepStatus): boolean {
  return status === 'complete' || status === 'error'
}

export function applyAgentStep(
  prev: Record<string, AgentStep[]>,
  turnId: string,
  step: AgentStep,
  now: number = Date.now(),
): Record<string, AgentStep[]> {
  const current = prev[turnId] ?? []
  const index = current.findIndex(existing => existing.tool_use_id === step.tool_use_id)

  if (index === -1) {
    const inserted: AgentStep = {
      ...step,
      startedAt: step.startedAt ?? now,
      ...(isTerminal(step.status) && step.completedAt === undefined ? { completedAt: now } : {}),
    }
    return { ...prev, [turnId]: [...current, inserted] }
  }

  const nextTurn = current.map((existing, i) => {
    if (i !== index) return existing
    const merged: AgentStep = {
      ...existing,
      ...step,
      startedAt: existing.startedAt ?? step.startedAt ?? now,
    }
    if (isTerminal(merged.status) && merged.completedAt === undefined) {
      merged.completedAt = now
    }
    return merged
  })
  return { ...prev, [turnId]: nextTurn }
}
