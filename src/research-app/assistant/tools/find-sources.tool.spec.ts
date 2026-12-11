import { describe, expect, it, jest } from '@jest/globals'
import { BadRequestException, ConflictException } from '@nestjs/common'
import {
  AI_RUN_KIND,
  ASSISTANT_CANDIDATE_STATUS,
  ASSISTANT_MESSAGE_TYPE,
  ASSISTANT_TOOL,
  ASSISTANT_TOOL_CALL_STATUS,
  FIND_SOURCES_QUESTION,
  type AssistantCandidate,
  type PaperSearchResult,
} from '@moderta/api-contracts/gaia'
import type { AssistantMessageRecord } from '@/research-app/assistant/interfaces/assistant-repository.interface'
import { AcademicTools, type AiStepContext, type ToolContext } from '@/research-app/assistant/tools/academic-tool'
import { FindSourcesTool } from '@/research-app/assistant/tools/find-sources.tool'
import type { ResearchRecord } from '@/research-app/research/interfaces/research-repository.interface'

// A stand-in for a dependency: records calls and answers whatever the test sets up.
const stub = () => jest.fn<(...args: any[]) => any>()

const RESEARCH_ID = '11111111-1111-4111-8111-111111111111'
const TOOL_CALL_ID = '22222222-2222-4222-8222-222222222222'
const USER_ID = '33333333-3333-4333-8333-333333333333'
const RUN = { id: TOOL_CALL_ID, kind: AI_RUN_KIND.PAPER_SEARCH, status: 'queued' }

const research = { id: RESEARCH_ID } as ResearchRecord
const toolCall = { id: TOOL_CALL_ID, researchId: RESEARCH_ID, toolId: ASSISTANT_TOOL.FIND_SOURCES } as AssistantMessageRecord

function answerRow(questionKey: string, text: string, optionId: string | null): AssistantMessageRecord {
  return { type: ASSISTANT_MESSAGE_TYPE.ANSWER, text, data: { questionKey, optionId } } as AssistantMessageRecord
}

function candidate(overrides: Partial<AssistantCandidate>): AssistantCandidate {
  return {
    candidateId: '44444444-4444-4444-8444-444444444444',
    status: ASSISTANT_CANDIDATE_STATUS.AVAILABLE,
    title: 'A paper',
    authors: ['A. Author'],
    venue: null,
    year: 2022,
    doi: null,
    paperUrl: null,
    citedByCount: 3,
    reliability: 'peer_reviewed',
    foundVia: 'search',
    relevance: 0.9,
    relevanceReason: 'On topic',
    ...overrides,
  }
}

function setup() {
  const repository = {
    addMany: stub().mockResolvedValue(undefined),
    findToolCallRows: stub().mockResolvedValue([]),
    setStatus: stub().mockResolvedValue(undefined),
    setData: stub().mockResolvedValue(undefined),
  }
  const sources = { findDois: stub().mockResolvedValue([]), lockResearchCreator: stub().mockResolvedValue(USER_ID) }
  const sourceAdder = { add: stub().mockResolvedValue({ id: 'run', kind: AI_RUN_KIND.SOURCE_PROCESSING, status: 'queued' }) }
  const ai = { send: stub().mockResolvedValue(RUN) }
  const tool = new FindSourcesTool(new AcademicTools(), repository as never, sources as never, sourceAdder as never, ai as never)

  const context: ToolContext = { userId: USER_ID, research, toolCall, options: {} }
  const aiContext: AiStepContext = { researchId: RESEARCH_ID, toolCall, options: {} }
  return { tool, repository, sources, sourceAdder, ai, context, aiContext }
}

describe('FindSourcesTool', () => {
  it('asks the first question when started', async () => {
    const { tool, repository } = setup()

    await tool.start({ userId: USER_ID, research, toolCallId: TOOL_CALL_ID, options: {} })

    const rows = repository.addMany.mock.calls[0][0]
    expect(rows[0]).toMatchObject({ id: TOOL_CALL_ID, type: ASSISTANT_MESSAGE_TYPE.TOOL_CALL, status: ASSISTANT_TOOL_CALL_STATUS.AWAITING_USER })
    expect(rows[1]).toMatchObject({ type: ASSISTANT_MESSAGE_TYPE.QUESTION, toolCallId: TOOL_CALL_ID, data: { questionKey: FIND_SOURCES_QUESTION.SUPPORTS } })
  })

  it('keeps the answer and asks the next question without calling the AI', async () => {
    const { tool, repository, ai, context } = setup()

    const run = await tool.onReply(context, { text: '  AI lowers costs  ' })

    expect(run).toBeNull()
    expect(ai.send).not.toHaveBeenCalled()
    const [answer, question] = repository.addMany.mock.calls[0][0]
    expect(answer).toMatchObject({ type: ASSISTANT_MESSAGE_TYPE.ANSWER, text: 'AI lowers costs' })
    expect(question).toMatchObject({ type: ASSISTANT_MESSAGE_TYPE.QUESTION, data: { questionKey: FIND_SOURCES_QUESTION.SOURCE_TYPES } })
  })

  it('rejects an option that is not one of the chips', async () => {
    const { tool, repository, context } = setup()
    repository.findToolCallRows.mockResolvedValue([answerRow(FIND_SOURCES_QUESTION.SUPPORTS, 'AI lowers costs', null)])

    await expect(tool.onReply(context, { optionId: 'nonsense' })).rejects.toBeInstanceOf(BadRequestException)
    await expect(tool.onReply(context, { text: 'free text' })).rejects.toBeInstanceOf(BadRequestException)
  })

  it('starts the paper search after the last answer, using the tool call id as the task id', async () => {
    const { tool, repository, ai, context } = setup()
    repository.findToolCallRows.mockResolvedValue([
      answerRow(FIND_SOURCES_QUESTION.SUPPORTS, 'AI lowers costs', null),
      answerRow(FIND_SOURCES_QUESTION.SOURCE_TYPES, 'Any', 'any'),
    ])

    const run = await tool.onReply(context, { optionId: 'last_5_years' })

    expect(run).toEqual(RUN)
    const task = ai.send.mock.calls[0][0]
    expect(task.kind).toBe(AI_RUN_KIND.PAPER_SEARCH)
    expect(task.taskId).toBe(TOOL_CALL_ID)
    expect(task.input).toMatchObject({ researchId: RESEARCH_ID, supports: 'AI lowers costs', limit: 10 })
    expect(task.input.reliability).toEqual(['peer_reviewed', 'report', 'regulation', 'press'])
    expect(repository.setStatus).toHaveBeenCalledWith(TOOL_CALL_ID, ASSISTANT_TOOL_CALL_STATUS.RUNNING, {})
  })

  it('marks papers already in the research, comparing DOIs without regard to capitals', async () => {
    const { tool, repository, sources, aiContext } = setup()
    sources.findDois.mockResolvedValue(['10.1000/abc'])
    const result = {
      researchId: RESEARCH_ID,
      warnings: [],
      candidates: [candidate({ doi: ' 10.1000/ABC ' }), candidate({ doi: '10.1000/new' }), candidate({ doi: null })],
    } as unknown as PaperSearchResult

    await tool.onAiResult(aiContext, result)

    const saved = repository.addMany.mock.calls[0][0][0].data.candidates as AssistantCandidate[]
    expect(saved.map((item) => item.status)).toEqual([
      ASSISTANT_CANDIDATE_STATUS.ALREADY_IN_RESEARCH,
      ASSISTANT_CANDIDATE_STATUS.AVAILABLE,
      ASSISTANT_CANDIDATE_STATUS.AVAILABLE,
    ])
    expect(repository.setStatus).toHaveBeenCalledWith(TOOL_CALL_ID, ASSISTANT_TOOL_CALL_STATUS.AWAITING_USER, {})
  })

  it('records an error and fails the tool call when the search fails', async () => {
    const { tool, repository, aiContext } = setup()

    await tool.onAiFailure(aiContext)

    expect(repository.addMany.mock.calls[0][0][0]).toMatchObject({ type: ASSISTANT_MESSAGE_TYPE.ERROR })
    expect(repository.setStatus).toHaveBeenCalledWith(TOOL_CALL_ID, ASSISTANT_TOOL_CALL_STATUS.FAILED, {})
  })

  describe('adding the chosen papers', () => {
    const available = candidate({ candidateId: '55555555-5555-4555-8555-555555555555' })
    const present = candidate({ candidateId: '66666666-6666-4666-8666-666666666666', status: ASSISTANT_CANDIDATE_STATUS.ALREADY_IN_RESEARCH })
    const resultsRow = { id: 'results-row', type: ASSISTANT_MESSAGE_TYPE.RESULTS, data: { candidates: [available, present] } } as AssistantMessageRecord

    it('adds only the available papers, marks them added and finishes the tool call', async () => {
      const { tool, repository, sourceAdder, context } = setup()
      repository.findToolCallRows.mockResolvedValue([resultsRow])

      await tool.onAction(context, { action: 'add_sources', candidateIds: [available.candidateId] })

      expect(sourceAdder.add).toHaveBeenCalledTimes(1)
      const updated = repository.setData.mock.calls[0][1].candidates as AssistantCandidate[]
      expect(updated.map((item) => item.status)).toEqual([ASSISTANT_CANDIDATE_STATUS.ADDED, ASSISTANT_CANDIDATE_STATUS.ALREADY_IN_RESEARCH])
      expect(repository.setStatus).toHaveBeenCalledWith(TOOL_CALL_ID, ASSISTANT_TOOL_CALL_STATUS.DONE, {})
    })

    it('refuses a paper that is not in the results', async () => {
      const { tool, repository, sourceAdder, context } = setup()
      repository.findToolCallRows.mockResolvedValue([resultsRow])

      await expect(
        tool.onAction(context, { action: 'add_sources', candidateIds: ['77777777-7777-4777-8777-777777777777'] }),
      ).rejects.toBeInstanceOf(BadRequestException)
      expect(sourceAdder.add).not.toHaveBeenCalled()
    })

    it('refuses when there is nothing new to add or no results yet', async () => {
      const { tool, repository, context } = setup()

      await expect(tool.onAction(context, { action: 'add_sources', candidateIds: [available.candidateId] })).rejects.toBeInstanceOf(ConflictException)

      repository.findToolCallRows.mockResolvedValue([resultsRow])
      await expect(tool.onAction(context, { action: 'add_sources', candidateIds: [present.candidateId] })).rejects.toBeInstanceOf(ConflictException)
    })
  })
})
