import { Inject, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common'
import { AI_RUN_KIND, ASSISTANT_TOOL_CALL_NOT_FOUND_MESSAGE, type AiError, type PaperSearchResult } from '@moderta/api-contracts/gaia'
import { AiHandlers, type AiResponseHandler } from '@/ai/ai-handlers'
import type { RepositoryOptions } from '@/common/database/repository-options'
import { TRANSACTION_RUNNER, type TransactionRunner } from '@/common/database/transaction-runner'
import { AppLogger } from '@/log'
import { ASSISTANT_REPOSITORY } from '@/research-app/assistant/interfaces/assistant-repository.interface'
import { AssistantRepository } from '@/research-app/assistant/repositories/assistant.repository'
import { AcademicTools, type AiStepContext } from '@/research-app/assistant/tools/academic-tool'


@Injectable()
export class PaperSearchHandler implements AiResponseHandler<typeof AI_RUN_KIND.PAPER_SEARCH>, OnModuleInit {
  readonly kind = AI_RUN_KIND.PAPER_SEARCH

  constructor(
    @Inject(AiHandlers) private readonly handlers: AiHandlers,
    @Inject(ASSISTANT_REPOSITORY) private readonly repository: AssistantRepository,
    @Inject(AcademicTools) private readonly tools: AcademicTools,
    @Inject(TRANSACTION_RUNNER) private readonly transactions: TransactionRunner,
    @Inject(AppLogger) private readonly logger: AppLogger,
  ) { }

  onModuleInit(): void {
    this.handlers.register(this)
  }

  async onSucceeded(taskId: string, result: PaperSearchResult): Promise<void> {
    await this.forToolCall(taskId, (context, tool) => tool.onAiResult(context, result))
  }

  async onFailed(taskId: string, error: AiError): Promise<void> {
    this.logger.warn(`Paper search ${taskId} failed: ${error.code} ${error.message}`, PaperSearchHandler.name)
    await this.forToolCall(taskId, (context, tool) => tool.onAiFailure(context))
  }

  private async forToolCall(
    taskId: string,
    step: (context: AiStepContext, tool: ReturnType<AcademicTools['get']>) => Promise<void>,
  ): Promise<void> {

    try {

      await this.transactions.run(async (options: RepositoryOptions) => {
        const toolCall = await this.repository.findToolCall(taskId, options)
        if (!toolCall || toolCall.toolId === null) throw new NotFoundException(ASSISTANT_TOOL_CALL_NOT_FOUND_MESSAGE)

        await step({ researchId: toolCall.researchId, toolCall, options }, this.tools.get(toolCall.toolId))
      })

    } catch (error) {

      if (error instanceof NotFoundException) {
        this.logger.warn(`Tool call ${taskId} not found, paper search answer ignored`, PaperSearchHandler.name)
        return
      }

      throw error

    }
  }

}
