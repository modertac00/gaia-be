import { ASSISTANT_MESSAGE_TYPE, type AssistantMessage } from '@moderta/api-contracts/gaia'
import type {
  AnswerData,
  AssistantMessageRecord,
  QuestionData,
  ResultsData,
} from '@/research-app/assistant/interfaces/assistant-repository.interface'

export function toAssistantMessage(record: AssistantMessageRecord): AssistantMessage {
  const base = {
    id: record.id,
    researchId: record.researchId,
    role: record.role,
    text: record.text,
    toolId: record.toolId,
    toolCallId: record.toolCallId,
    createdAt: record.createdAt.toISOString(),
  }

  switch (record.type) {
    case ASSISTANT_MESSAGE_TYPE.TOOL_CALL:
      return { ...base, type: record.type, status: record.status ?? 'done' }
    case ASSISTANT_MESSAGE_TYPE.QUESTION: {
      const data = record.data as QuestionData
      return { ...base, type: record.type, questionKey: data.questionKey, options: data.options }
    }
    case ASSISTANT_MESSAGE_TYPE.ANSWER: {
      const data = record.data as AnswerData
      return { ...base, type: record.type, questionKey: data.questionKey, optionId: data.optionId }
    }
    case ASSISTANT_MESSAGE_TYPE.RESULTS:
      return { ...base, type: record.type, candidates: (record.data as ResultsData).candidates }
    default:
      return { ...base, type: record.type }
  }
}
