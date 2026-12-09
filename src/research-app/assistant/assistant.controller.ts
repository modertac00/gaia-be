import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, Post, Query } from '@nestjs/common'
import {
  type AssistantMessage,
  type AssistantStepAccepted,
  type AssistantToolCallParam,
  assistantToolCallParamSchema,
  type AssistantToolCallStarted,
  type ListAssistantMessagesQuery,
  listAssistantMessagesQuerySchema,
  type ReplyToAssistantToolDto,
  replyToAssistantToolSchema,
  type ResearchIdParam,
  researchIdParamSchema,
  type RunAssistantActionDto,
  runAssistantActionSchema,
  type StartAssistantToolDto,
  startAssistantToolSchema,
} from '@moderta/api-contracts/gaia'
import { CurrentUser } from '@/common/auth'
import type { ListResult } from '@/common/http/response-results'
import { ZodValidationPipe } from '@/common/pipes/zod-validation.pipe'
import { AssistantService } from '@/research-app/assistant/services/assistant.service'
import {
  ApiAssistantController,
  ApiListAssistantMessages,
  ApiReplyToAssistantTool,
  ApiRunAssistantAction,
  ApiStartAssistantTool,
} from './assistant.swagger'

@ApiAssistantController()
@Controller('research/:researchId/assistant')
export class AssistantController {
  constructor(@Inject(AssistantService) private readonly assistantService: AssistantService) { }

  @ApiListAssistantMessages()
  @Get('messages')
  list(
    @CurrentUser('id') userId: string,
    @Param(new ZodValidationPipe(researchIdParamSchema)) params: ResearchIdParam,
    @Query(new ZodValidationPipe(listAssistantMessagesQuerySchema)) query: ListAssistantMessagesQuery,
  ): Promise<ListResult<AssistantMessage>> {
    return this.assistantService.list(userId, params.researchId, query)
  }

  @ApiStartAssistantTool()
  @Post('tool-calls')
  @HttpCode(HttpStatus.CREATED)
  start(
    @CurrentUser('id') userId: string,
    @Param(new ZodValidationPipe(researchIdParamSchema)) params: ResearchIdParam,
    @Body(new ZodValidationPipe(startAssistantToolSchema)) body: StartAssistantToolDto,
  ): Promise<AssistantToolCallStarted> {
    return this.assistantService.startTool(userId, params.researchId, body)
  }

  @ApiReplyToAssistantTool()
  @Post('tool-calls/:toolCallId/replies')
  @HttpCode(HttpStatus.ACCEPTED)
  reply(
    @CurrentUser('id') userId: string,
    @Param(new ZodValidationPipe(assistantToolCallParamSchema)) params: AssistantToolCallParam,
    @Body(new ZodValidationPipe(replyToAssistantToolSchema)) body: ReplyToAssistantToolDto,
  ): Promise<AssistantStepAccepted> {
    return this.assistantService.reply(userId, params.researchId, params.toolCallId, body)
  }

  @ApiRunAssistantAction()
  @Post('tool-calls/:toolCallId/actions')
  @HttpCode(HttpStatus.ACCEPTED)
  runAction(
    @CurrentUser('id') userId: string,
    @Param(new ZodValidationPipe(assistantToolCallParamSchema)) params: AssistantToolCallParam,
    @Body(new ZodValidationPipe(runAssistantActionSchema)) body: RunAssistantActionDto,
  ): Promise<AssistantStepAccepted> {
    return this.assistantService.runAction(userId, params.researchId, params.toolCallId, body)
  }
}
