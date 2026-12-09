import { randomUUID } from 'node:crypto'
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import {
  ASSISTANT_MESSAGE_TYPE,
  INVALID_CURSOR_MESSAGE,
  ASSISTANT_NOT_WAITING_MESSAGE,
  ASSISTANT_TOOL_CALL_NOT_FOUND_MESSAGE,
  ASSISTANT_TOOL_CALL_STATUS,
  REALTIME_RESOURCE,
  RESEARCH_STATUS,
  SOURCE_LOCKED_MESSAGE,
  type AiRunRef,
  type AssistantMessage,
  type AssistantStepAccepted,
  type AssistantToolCallStarted,
  type ListAssistantMessagesQuery,
  type ReplyToAssistantToolDto,
  type RunAssistantActionDto,
  type StartAssistantToolDto,
} from '@moderta/api-contracts/gaia'
import { decodeCursor, toRecordPage } from '@/common/database/cursor-pagination'
import type { RepositoryOptions } from '@/common/database/repository-options'
import { TRANSACTION_RUNNER, type TransactionRunner } from '@/common/database/transaction-runner'
import { ValidationFailedException } from '@/common/http/api-exception'
import { type ListResult, paginated } from '@/common/http/response-results'
import { ResearchEvents } from '@/realtime/research-events.service'
import { ASSISTANT_REPOSITORY, type AssistantMessageRecord } from '@/research-app/assistant/interfaces/assistant-repository.interface'
import { AssistantRepository } from '@/research-app/assistant/repositories/assistant.repository'
import { AcademicTools, type ToolContext } from '@/research-app/assistant/tools/academic-tool'
import { toAssistantMessage } from '@/research-app/assistant/utils/assistant-mapper'
import { ResearchAccess } from '@/research-app/research/services/research-access.service'

@Injectable()
export class AssistantService {
  constructor(
    @Inject(ASSISTANT_REPOSITORY) private readonly repository: AssistantRepository,
    @Inject(TRANSACTION_RUNNER) private readonly transactions: TransactionRunner,
    @Inject(ResearchAccess) private readonly research: ResearchAccess,
    @Inject(AcademicTools) private readonly tools: AcademicTools,
    @Inject(ResearchEvents) private readonly events: ResearchEvents,
  ) { }

  async list(userId: string, researchId: string, query: ListAssistantMessagesQuery): Promise<ListResult<AssistantMessage>> {
    const { cursor, limit } = query
    const after = cursor ? decodeCursor(cursor) : null
    if (cursor && !after) throw new ValidationFailedException({ cursor: [INVALID_CURSOR_MESSAGE] })

    await this.research.assertVisible(userId, researchId)

    const page = toRecordPage(await this.repository.findPage(researchId, { after, limit }), limit)
    return paginated<AssistantMessage>({ items: page.records.map(toAssistantMessage).reverse(), nextCursor: page.nextCursor }, limit)
  }

  async startTool(userId: string, researchId: string, dto: StartAssistantToolDto): Promise<AssistantToolCallStarted> {
    const toolCallId = randomUUID()

    await this.transactions.run(async (options) => {
      const research = await this.research.assertVisible(userId, researchId, options)
      this.assertNotVerified(research.status)

      await this.tools.get(dto.toolId).start({ userId, research, toolCallId, options })
    })

    this.events.dataChanged({ researchId, resource: REALTIME_RESOURCE.ASSISTANT })
    return { toolCallId }
  }

  reply(userId: string, researchId: string, toolCallId: string, dto: ReplyToAssistantToolDto): Promise<AssistantStepAccepted> {
    return this.runStep(userId, researchId, toolCallId, (context) => this.tools.get(context.toolCall.toolId!).onReply(context, dto))
  }

  runAction(userId: string, researchId: string, toolCallId: string, dto: RunAssistantActionDto): Promise<AssistantStepAccepted> {
    return this.runStep(userId, researchId, toolCallId, (context) => this.tools.get(context.toolCall.toolId!).onAction(context, dto))
  }

  /** The checks every answer and action needs, then the tool's step, in one transaction. */
  private async runStep(
    userId: string,
    researchId: string,
    toolCallId: string,
    step: (context: ToolContext) => Promise<AiRunRef | null>,
  ): Promise<AssistantStepAccepted> {

    const run = await this.transactions.run(async (options) => {

      const research = await this.research.assertVisible(userId, researchId, options)

      this.assertNotVerified(research.status)

      const toolCall = await this.findToolCallOrThrow(researchId, toolCallId, options)
      if (toolCall.status !== ASSISTANT_TOOL_CALL_STATUS.AWAITING_USER) throw new ConflictException(ASSISTANT_NOT_WAITING_MESSAGE)
      return step({ userId, research, toolCall, options })

    })

    this.events.dataChanged({ researchId, resource: REALTIME_RESOURCE.ASSISTANT })
    return { toolCallId, run }
  }

  private async findToolCallOrThrow(researchId: string, toolCallId: string, options: RepositoryOptions): Promise<AssistantMessageRecord> {

    const toolCall = await this.repository.findToolCall(toolCallId, options)

    if (!toolCall || toolCall.researchId !== researchId || toolCall.type !== ASSISTANT_MESSAGE_TYPE.TOOL_CALL || toolCall.toolId === null) {
      throw new NotFoundException(ASSISTANT_TOOL_CALL_NOT_FOUND_MESSAGE)
    }

    return toolCall

  }

  private assertNotVerified(status: string): void {
    if (status === RESEARCH_STATUS.VERIFIED) throw new ConflictException(SOURCE_LOCKED_MESSAGE)
  }

}
