import type { AgentStep, AgentStepsContent } from './chat/agent-steps'

export interface ChatMetadata {
  chat_id: string
  user_id: string
  version: number
  title: string | null
  created_at: string
  updated_at: string
}

export interface SupplementSuggestionsContent {
  tool_type: 'supplement_suggestions'
  supplements: Record<string, string>
  ailments: string[]
  supplements_score: number
}

export type Gender = 'male' | 'female' | 'other'
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'very_active'

export interface UserProfile {
  name: string
  age: number
  gender: Gender
  goals: string[]
  activity_level: ActivityLevel
  medications?: string
  medical_conditions?: string
}

export interface UserProfileFormContent {
  tool_type: 'user_profile_form'
  prefill?: Partial<UserProfile>
}

export interface UserProfileFormSubmissionContent {
  tool_type: 'user_profile_form_submission'
  data: UserProfile
}

export interface MentionData {
  id: string
  type: 'product' | 'category'
  label: string
}

export interface ProductRecommendation {
  id: string
  product_name: string
  brand: string
  final_score: number | null
  safety_status: string | null
  quality_verification_status: string | null
  image_url: string | null
  price_inr: number | null
  asin: string | null
  buy_url: string
  verdict: string
  category_slug: string
}

export interface ProductRecommendationRef {
  id: string
  verdict: string
}

export interface ProductRecommendationsContent {
  tool_type: 'product_recommendations'
  heading: string
  products: ProductRecommendationRef[]
  reasoning: string
}

export interface ProductHighlight {
  label: string
  score?: number
  max?: number
  value?: string
  note: string
}

export interface ProductDetailInlineContent {
  tool_type: 'product_detail_inline'
  id: string
  highlights: ProductHighlight[]
  answer_context: string
}

export interface ComparisonProduct {
  id: string
  product_name: string
  brand: string
  final_score: number | null
  safety_status: string | null
  price_inr: number | null
  asin: string | null
  buy_url: string
  highlights: Record<string, string>
}

export interface ProductComparisonInlineContent {
  tool_type: 'product_comparison_inline'
  products: ComparisonProduct[]
  verdict: string
}

export interface MCQQuestion {
  question_text: string
  options: string[]
  multi_select?: boolean
}

export interface MCQAnswer {
  question_text: string
  selected: string[]
}

export interface MultipleChoiceQuestionsContent {
  tool_type: 'multiple_choice_questions'
  tool_use_id: string
  title: string
  questions: MCQQuestion[]
  submitted?: MCQAnswer[]
}

export interface MultipleChoiceAnswersContent {
  tool_type: 'multiple_choice_answers'
  tool_use_id: string
  answers: MCQAnswer[]
}

export type SafetyStatus = 'pass' | 'caution' | 'avoid'
export type EvidenceLevel = 'strong' | 'moderate' | 'weak' | 'anecdotal'

export interface SafetyVerdictContent {
  tool_type: 'safety_verdict'
  tool_use_id: string
  status: SafetyStatus
  supplement: string
  drug_or_condition: string
  summary: string
  evidence_level: EvidenceLevel
  recommendation?: string
}

export interface ConversationStartersContent {
  tool_type: 'conversation_starters'
  tool_use_id: string
  chips: string[]
}

export interface ProductRenderRef {
  id: string
  verdict?: string
  highlights?: ProductHighlight[]
}

export interface ProductRenderContent {
  tool_type: 'product_render'
  tool_use_id: string
  heading?: string
  products: ProductRenderRef[]
  layout?: 'auto' | 'stack' | 'detail' | 'compare'
  note?: string
  streaming?: boolean
}

export type ToolUseContent =
  | ProductRenderContent
  | SupplementSuggestionsContent
  | UserProfileFormContent
  | UserProfileFormSubmissionContent
  | ProductRecommendationsContent
  | ProductDetailInlineContent
  | ProductComparisonInlineContent
  | MultipleChoiceQuestionsContent
  | MultipleChoiceAnswersContent
  | SafetyVerdictContent
  | ConversationStartersContent

export interface ChatMessage {
  role: 'user' | 'assistant' | 'tool_use' | 'agent_steps'
  content: string | ToolUseContent | AgentStepsContent
  mentions?: MentionData[]
  id?: string
  status?: 'sending' | 'sent' | 'error'
  created_at?: string
  turn_id?: string
  /** Seq of the stored row that holds this message. A local message has none until the server echoes it. */
  seq?: number
  kind?: 'text' | 'reasoning'
  /** Seqs of deltas that built this bubble. Used to replace it from block_end. */
  sourceSeqs?: number[]
  /** Set when block_end has closed this bubble. Later deltas start a new one. */
  finalized?: boolean
}

/** A turn that the user can send again with the same turn id (spec 1 section 9). */
export interface RetryTurn {
  turnId: string
  messages: ChatMessage[]
}

export interface ChatHistoryResponse {
  version: number
  resume_seq?: number
  messages: Array<{
    role: 'user' | 'assistant'
    content: Array<Record<string, unknown>>
    seq?: number
  }>
}

export interface HistoryResponse {
  conversations: ChatMetadata[]
}

export interface SendMessageOpts {
  mentions?: MentionData[]
  category?: string
}

export interface ReasoningTiming {
  startedAt: number
  completedAt?: number
}

export interface ChatEntry {
  messages: ChatMessage[]
  version: number
  agentSteps: Record<string, AgentStep[]>
  turnStartedAt: Record<string, number>
  reasoningTimings: Record<string, ReasoningTiming[]>
  isStreaming: boolean
  pendingToolUseId: string | null
  retryTurn: RetryTurn | null
  /** The entry can miss server rows, so the app loads the history again before the next send (spec 1 section 8). */
  needsReload: boolean
  chatEnded: boolean
  loadError: 'not_found' | 'forbidden' | 'unavailable' | null
}

export interface ChatProductContext {
  id: string
  product_name: string
  brand: string
  final_score: number | null
  rubric_version: string | null
  safety_status: string | null
  quality_verification_status: string | null
  category_slug: string
  image_url: string | null
  primary_buy_link: { retailer_key: string | null; asin: string | null; price_inr: number | null; url: string } | null
}
