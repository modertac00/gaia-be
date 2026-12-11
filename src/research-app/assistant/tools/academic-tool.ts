import { Injectable } from '@nestjs/common'
import type { AiRunRef, AssistantTool, PaperSearchResult, RunAssistantActionDto } from '@moderta/api-contracts/gaia'
import type { RepositoryOptions } from '@/common/database/repository-options'
import type { AssistantMessageRecord } from '@/research-app/assistant/interfaces/assistant-repository.interface'
import type { ResearchRecord } from '@/research-app/research/interfaces/research-repository.interface'

/** What every step of a tool gets: who is acting, on which research, and the tool call it belongs to. */
export interface ToolContext {
  userId: string
  research: ResearchRecord
  toolCall: AssistantMessageRecord
  options: RepositoryOptions
}

/** What the steps that answer an AI task get. No person is acting then, so there is only the research id. */
export interface AiStepContext {
  researchId: string
  toolCall: AssistantMessageRecord
  options: RepositoryOptions
}

export interface ToolReply {
  text?: string
  optionId?: string
}

/** The AI results a tool can receive. Add a member here when another tool needs its own AI task. */
export type ToolAiResult = PaperSearchResult


export interface AcademicTool {
  readonly id: AssistantTool
  start(context: Omit<ToolContext, 'toolCall'> & { toolCallId: string }): Promise<void>
  onReply(context: ToolContext, reply: ToolReply): Promise<AiRunRef | null>
  onAiResult(context: AiStepContext, result: ToolAiResult): Promise<void>
  onAiFailure(context: AiStepContext): Promise<void>
  onAction(context: ToolContext, action: RunAssistantActionDto): Promise<AiRunRef | null>
}

/** Tools register themselves here; the service and the AI handler look them up by id. */
@Injectable()
export class AcademicTools {
  private readonly tools = new Map<AssistantTool, AcademicTool>()

  register(tool: AcademicTool): void {
    if (this.tools.has(tool.id)) throw new Error(`An academic tool is already registered for "${tool.id}"`)
    this.tools.set(tool.id, tool)
  }

  get(id: AssistantTool): AcademicTool {
    const tool = this.tools.get(id)
    if (!tool) throw new Error(`No academic tool is registered for "${id}"`)
    return tool
  }
}
