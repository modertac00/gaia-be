import { applyDecorators, HttpStatus } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import {
  assistantMessageSchema,
  assistantStepAcceptedSchema,
  assistantToolCallParamSchema,
  assistantToolCallStartedSchema,
  listAssistantMessagesQuerySchema,
  replyToAssistantToolSchema,
  researchIdParamSchema,
  runAssistantActionSchema,
  startAssistantToolSchema,
} from '@moderta/api-contracts/gaia'
import { ApiErrorResponses, ApiZodListResponse, ApiZodResponse, ZodBody, ZodParam, ZodQuery } from '@/common/swagger'

const { BAD_REQUEST, UNAUTHORIZED, NOT_FOUND, CONFLICT, SERVICE_UNAVAILABLE } = HttpStatus

export const ApiAssistantController = () => applyDecorators(ApiTags('assistant'), ApiBearerAuth())

export const ApiListAssistantMessages = () =>
  applyDecorators(
    ApiOperation({ summary: 'List the research assistant conversation, oldest first within each page' }),
    ZodParam(researchIdParamSchema),
    ZodQuery(listAssistantMessagesQuerySchema),
    ApiZodListResponse(assistantMessageSchema, HttpStatus.OK, 'A page of the conversation; the cursor leads to older messages'),
    ApiErrorResponses(BAD_REQUEST, UNAUTHORIZED, NOT_FOUND),
  )

export const ApiStartAssistantTool = () =>
  applyDecorators(
    ApiOperation({ summary: 'Start an assistant tool; the tool asks its first question' }),
    ZodParam(researchIdParamSchema),
    ZodBody(startAssistantToolSchema),
    ApiZodResponse(assistantToolCallStartedSchema, HttpStatus.CREATED, 'The tool call that now waits for an answer'),
    ApiErrorResponses(BAD_REQUEST, UNAUTHORIZED, NOT_FOUND, CONFLICT),
  )

export const ApiReplyToAssistantTool = () =>
  applyDecorators(
    ApiOperation({
      summary: 'Answer the question a tool is waiting on',
      description: 'Send `text` for a question asked in words or `optionId` for one with options. The last answer starts the AI search.',
    }),
    ZodParam(assistantToolCallParamSchema),
    ZodBody(replyToAssistantToolSchema),
    ApiZodResponse(assistantStepAcceptedSchema, HttpStatus.ACCEPTED, 'Answer kept; run is set when it started AI work'),
    ApiErrorResponses(BAD_REQUEST, UNAUTHORIZED, NOT_FOUND, CONFLICT, SERVICE_UNAVAILABLE),
  )

export const ApiRunAssistantAction = () =>
  applyDecorators(
    ApiOperation({ summary: 'Act on the results of a tool, for example add the chosen papers as sources' }),
    ZodParam(assistantToolCallParamSchema),
    ZodBody(runAssistantActionSchema),
    ApiZodResponse(assistantStepAcceptedSchema, HttpStatus.ACCEPTED, 'Action done; run follows the AI reading the new sources'),
    ApiErrorResponses(BAD_REQUEST, UNAUTHORIZED, NOT_FOUND, CONFLICT, SERVICE_UNAVAILABLE),
  )
