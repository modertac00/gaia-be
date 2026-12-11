import { describe, expect, it, jest } from '@jest/globals'
import { ASSISTANT_TOOL } from '@moderta/api-contracts/gaia'
import { PaperSearchHandler } from '@/research-app/assistant/handlers/paper-search.handler'

// A stand-in for a dependency: records calls and answers whatever the test sets up.
const stub = () => jest.fn<(...args: any[]) => any>()

const RESEARCH_ID = '11111111-1111-4111-8111-111111111111'
const TOOL_CALL_ID = '22222222-2222-4222-8222-222222222222'

function setup(toolCall: object | null) {
  const repository = { findToolCall: stub().mockResolvedValue(toolCall) }
  const tool = { onAiResult: stub(), onAiFailure: stub() }
  const tools = { get: stub().mockReturnValue(tool) }
  const transactions = { run: stub().mockImplementation((work: (options: object) => unknown) => work({})) }
  const logger = { warn: stub() }
  const handler = new PaperSearchHandler({ register: stub() } as never, repository as never, tools as never, transactions as never, logger as never)
  return { handler, tool, tools, logger }
}

describe('PaperSearchHandler', () => {
  it('gives the result to the tool of the tool call whose id is the task id', async () => {
    const toolCall = { id: TOOL_CALL_ID, researchId: RESEARCH_ID, toolId: ASSISTANT_TOOL.FIND_SOURCES }
    const { handler, tool, tools } = setup(toolCall)
    const result = { researchId: RESEARCH_ID, candidates: [], warnings: [] }

    await handler.onSucceeded(TOOL_CALL_ID, result)

    expect(tools.get).toHaveBeenCalledWith(ASSISTANT_TOOL.FIND_SOURCES)
    expect(tool.onAiResult).toHaveBeenCalledWith({ researchId: RESEARCH_ID, toolCall, options: {} }, result)
  })

  it('tells the tool when the search failed', async () => {
    const { handler, tool } = setup({ id: TOOL_CALL_ID, researchId: RESEARCH_ID, toolId: ASSISTANT_TOOL.FIND_SOURCES })

    await handler.onFailed(TOOL_CALL_ID, { code: 'internal_error', message: 'boom' })

    expect(tool.onAiFailure).toHaveBeenCalledTimes(1)
  })

  it('ignores an answer whose tool call is gone', async () => {
    const { handler, tool, logger } = setup(null)

    await expect(handler.onSucceeded(TOOL_CALL_ID, { researchId: RESEARCH_ID, candidates: [], warnings: [] })).resolves.toBeUndefined()
    expect(tool.onAiResult).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalled()
  })
})
