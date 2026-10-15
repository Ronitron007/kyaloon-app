import type {
  BuyingErrorCode,
  ConfirmListingInput,
  ConfirmListingResult,
  RequestHandoffInput,
  RequestHandoffResult,
  StepResult,
  StopAtPaymentInput,
  StopAtPaymentResult,
  TaskSettings,
  TaskState,
} from '../agent-contracts'
import type { SessionAgent } from '../../lib/chat/stream/ChatTransportSession'

export type ControlTool = 'confirm_listing' | 'request_handoff' | 'stop_at_payment'

interface ControlRequestBase {
  readonly chatId: string
  readonly toolUseId: string
  readonly recovered: boolean
}

export type ControlRequest =
  | (ControlRequestBase & { readonly tool: 'confirm_listing'; readonly input: ConfirmListingInput })
  | (ControlRequestBase & { readonly tool: 'request_handoff'; readonly input: RequestHandoffInput })
  | (ControlRequestBase & { readonly tool: 'stop_at_payment'; readonly input: StopAtPaymentInput })

export type ControlAnswer =
  | { readonly tool: 'confirm_listing'; readonly decision: ConfirmListingResult['decision'] }
  | {
      readonly tool: 'request_handoff'
      readonly outcome: RequestHandoffResult['outcome']
      readonly user_ms: RequestHandoffResult['user_ms']
      readonly host_approved?: RequestHandoffResult['host_approved']
    }
  | { readonly tool: 'stop_at_payment'; readonly outcome: StopAtPaymentResult['outcome'] }

export type AnswerFor<T extends ControlTool> = Extract<ControlAnswer, { readonly tool: T }>

export interface AgentUiPort {
  answer<R extends ControlRequest>(request: R, signal: AbortSignal): Promise<AnswerFor<R['tool']>>
}

export interface StartRequest {
  readonly chatId: string
  readonly toolUseId: string
  readonly targetId: string
  readonly settings: TaskSettings
}

export type StartOutcome =
  | { readonly kind: 'started' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'refused'; readonly code: BuyingErrorCode }
  | { readonly kind: 'unavailable'; readonly reason: 'not_ready' | 'no_open_start' | 'stopped' }

export type CancelStartOutcome = 'cancelled' | 'already_answered' | 'unavailable'

export interface StepView {
  readonly toolUseId: string
  readonly statusLine: string
  readonly results: StepResult['results']
}

export type AgentPhase = 'running' | 'halted' | 'stopped'

export interface AgentControls {
  phase(): AgentPhase
  start(request: StartRequest): Promise<StartOutcome>
  cancelStart(chatId: string, toolUseId: string): Promise<CancelStartOutcome>
  task(chatId: string): TaskState | null
  lastStep(chatId: string): StepView | null
  subscribe(listener: () => void): () => void
  attachUi(port: AgentUiPort): () => void
}

export interface AgentClient extends SessionAgent, AgentControls {
  readonly userId: string
  stop(options: { readonly forget: boolean }): Promise<void>
}
