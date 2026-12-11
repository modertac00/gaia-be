import {
  ASSISTANT_MESSAGE_TYPE_VALUES,
  ASSISTANT_TOOL_CALL_STATUS_VALUES,
  ASSISTANT_TOOL_VALUES,
  CHAT_ROLE_VALUES,
  type AssistantMessageType,
  type AssistantTool,
  type AssistantToolCallStatus,
  type ChatRole,
} from '@moderta/api-contracts/gaia'
import { Column, CreatedAt, DataType, Model, Table } from 'sequelize-typescript'

@Table({ tableName: 'research_assistant_messages', underscored: true, timestamps: true, updatedAt: false })
export class ResearchAssistantMessageModel extends Model {
  @Column({ type: DataType.UUID, primaryKey: true, defaultValue: DataType.UUIDV4, allowNull: false })
  declare id: string

  @Column({ type: DataType.UUID, allowNull: false })
  declare researchId: string

  @Column({ type: DataType.TEXT, allowNull: false, validate: { isIn: [CHAT_ROLE_VALUES] } })
  declare role: ChatRole

  @Column({ type: DataType.TEXT, allowNull: false, validate: { isIn: [ASSISTANT_MESSAGE_TYPE_VALUES] } })
  declare type: AssistantMessageType

  @Column({ type: DataType.TEXT, allowNull: false, defaultValue: '' })
  declare text: string

  @Column({ type: DataType.TEXT, allowNull: true, validate: { isIn: [ASSISTANT_TOOL_VALUES] } })
  declare toolId: AssistantTool | null

  // Null on the tool_call row itself; every other row of the call points to it.
  @Column({ type: DataType.UUID, allowNull: true })
  declare toolCallId: string | null

  // Only tool_call rows have a status.
  @Column({ type: DataType.TEXT, allowNull: true, validate: { isIn: [ASSISTANT_TOOL_CALL_STATUS_VALUES] } })
  declare status: AssistantToolCallStatus | null

  // question: { questionKey, options }; answer: { questionKey, optionId }; results: { candidates }.
  @Column({ type: DataType.JSONB, allowNull: true })
  declare data: Record<string, unknown> | null

  @Column({ type: DataType.UUID, allowNull: true })
  declare llmRunId: string | null

  @Column({ type: DataType.UUID, allowNull: true })
  declare createdBy: string | null

  @CreatedAt
  declare createdAt: Date
}
