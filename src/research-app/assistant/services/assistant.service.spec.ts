import { describe, expect, it, jest } from '@jest/globals'
import { ConflictException, NotFoundException } from '@nestjs/common'
import {
  ASSISTANT_MESSAGE_TYPE,
  ASSISTANT_TOOL,
  ASSISTANT_TOOL_CALL_STATUS,
  REALTIME_RESOURCE,
  RESEARCH_STATUS,
} from '@moderta/api-contracts/gaia'
import { AssistantService } from '@/research-app/assistant/services/assistant.service'

// A stand-in for a dependency: records calls and answers whatever the test sets up.
const stub = () => jest.fn<(...args: any[]) => any>()

const RESEARCH_ID = '11111111-1111-4111-8111-111111111111'
const TOOL_CALL_ID = '22222222-2222-4222-8222-222222222222'
const USER_ID = '33333333-3333-4333-8333-333333333333'

function setup(overrides: { researchStatus?: string; toolCall?: object | null } = {}) {
  const toolCall =
    overrides.toolCall === undefined
      ? {
          id: TOOL_CALL_ID,
          researchId: RESEARCH_ID,
          type: ASSISTANT_MESSAGE_TYPE.TOOL_CALL,
          toolId: ASSISTANT_TOOL.FIND_SOURCES,
          status: ASSISTANT_TOOL_CALL_STATUS.AWAITING_USER,
        }
      : overrides.toolCall

  const repository = { findToolCall: stub().mockResolvedValue(toolCall) }
  const transactions = { run: stub().mockImplementation((work: (options: object) => unknown) => work({})) }
  const research = { assertVisible: stub().mockResolvedValue({ id: RESEARCH_ID, status: overrides.researchStatus ?? RESEARCH_STATUS.DRAFT }) }
  const tool = { start: stub(), onReply: stub().mockResolvedValue(null), onAction: stub().mockResolvedValue(null) }
  const tools = { get: stub().mockReturnValue(tool) }
  const events = { dataChanged: stub() }

  const service = new AssistantService(repository as never, transactions as never, research as never, tools as never, events as never)
  return { service, tool, events, repository }
}

describe('AssistantService', () => {
  it('passes an answer to the tool and tells the screen the conversation changed', async () => {
    const { service, tool, events } = setup()

    const result = await service.reply(USER_ID, RESEARCH_ID, TOOL_CALL_ID, { text: 'hello' })

    expect(tool.onReply).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ toolCallId: TOOL_CALL_ID, run: null })
    expect(events.dataChanged).toHaveBeenCalledWith({ researchId: RESEARCH_ID, resource: REALTIME_RESOURCE.ASSISTANT })
  })

  it('does nothing once the research is verified', async () => {
    const { service, tool, events } = setup({ researchStatus: RESEARCH_STATUS.VERIFIED })

    await expect(service.reply(USER_ID, RESEARCH_ID, TOOL_CALL_ID, { text: 'hello' })).rejects.toBeInstanceOf(ConflictException)
    await expect(service.startTool(USER_ID, RESEARCH_ID, { toolId: ASSISTANT_TOOL.FIND_SOURCES })).rejects.toBeInstanceOf(ConflictException)
    expect(tool.onReply).not.toHaveBeenCalled()
    expect(events.dataChanged).not.toHaveBeenCalled()
  })

  it('does not find a tool call of another research', async () => {
    const { service } = setup({ toolCall: { id: TOOL_CALL_ID, researchId: 'other', type: ASSISTANT_MESSAGE_TYPE.TOOL_CALL, toolId: ASSISTANT_TOOL.FIND_SOURCES } })

    await expect(service.reply(USER_ID, RESEARCH_ID, TOOL_CALL_ID, { text: 'hello' })).rejects.toBeInstanceOf(NotFoundException)
  })

  it('refuses an answer while the AI is working', async () => {
    const { service, tool } = setup({
      toolCall: {
        id: TOOL_CALL_ID,
        researchId: RESEARCH_ID,
        type: ASSISTANT_MESSAGE_TYPE.TOOL_CALL,
        toolId: ASSISTANT_TOOL.FIND_SOURCES,
        status: ASSISTANT_TOOL_CALL_STATUS.RUNNING,
      },
    })

    await expect(service.runAction(USER_ID, RESEARCH_ID, TOOL_CALL_ID, { action: 'add_sources', candidateIds: [] as never })).rejects.toBeInstanceOf(ConflictException)
    expect(tool.onAction).not.toHaveBeenCalled()
  })
})
