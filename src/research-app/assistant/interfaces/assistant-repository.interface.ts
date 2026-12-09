import type {
  AssistantCandidate,
  AssistantMessageType,
  AssistantOption,
  AssistantTool,
  AssistantToolCallStatus,
  ChatRole,
} from '@moderta/api-contracts/gaia'
import type { CursorPosition } from '@/common/database/cursor-pagination'
import type { RepositoryOptions } from '@/common/database/repository-options'

export const ASSISTANT_REPOSITORY = Symbol('ASSISTANT_REPOSITORY')

/** What the `data` column holds, by message type. */
export interface QuestionData {
  questionKey: string
  options: AssistantOption[]
}

export interface AnswerData {
  questionKey: string
  optionId: string | null
}

export interface ResultsData {
  candidates: AssistantCandidate[]
}

export type AssistantMessageData = QuestionData | AnswerData | ResultsData

export interface AssistantMessageRecord {
  id: string
  researchId: string
  role: ChatRole
  type: AssistantMessageType
  text: string
  toolId: AssistantTool | null
  toolCallId: string | null
  status: AssistantToolCallStatus | null
  data: AssistantMessageData | null
  createdAt: Date
}

export interface NewAssistantMessage {
  id: string
  researchId: string
  role: ChatRole
  type: AssistantMessageType
  text?: string
  toolId?: AssistantTool
  toolCallId?: string
  status?: AssistantToolCallStatus
  data?: AssistantMessageData
  createdBy?: string
}

export interface AssistantRepositoryPort {
  /** Saves the rows in order: each one is stamped a millisecond after the one before, so the conversation never mixes them up. */
  addMany(messages: NewAssistantMessage[], options: RepositoryOptions): Promise<void>
  findPage(researchId: string, page: { after: CursorPosition | null; limit: number }): Promise<AssistantMessageRecord[]>
  /** The tool_call row, locked when a transaction is given so two answers cannot run the same tool at once. */
  findToolCall(toolCallId: string, options: RepositoryOptions): Promise<AssistantMessageRecord | null>
  /** Every row that belongs to the tool call, oldest first. */
  findToolCallRows(toolCallId: string, options: RepositoryOptions): Promise<AssistantMessageRecord[]>
  setStatus(toolCallId: string, status: AssistantToolCallStatus, options: RepositoryOptions): Promise<void>
  setData(messageId: string, data: AssistantMessageData, options: RepositoryOptions): Promise<void>
}
