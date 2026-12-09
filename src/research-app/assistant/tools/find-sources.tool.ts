import { randomUUID } from 'node:crypto'
import { BadRequestException, ConflictException, Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import {
  AI_RUN_KIND,
  ASSISTANT_ACTION_UNAVAILABLE_MESSAGE,
  ASSISTANT_CANDIDATE_STATUS,
  ASSISTANT_CANDIDATE_UNKNOWN_MESSAGE,
  ASSISTANT_LIMITS,
  ASSISTANT_MESSAGE_TYPE,
  ASSISTANT_OPTION_UNKNOWN_MESSAGE,
  ASSISTANT_REPLY_INVALID_MESSAGE,
  ASSISTANT_SEARCH_FAILED_MESSAGE,
  ASSISTANT_TOOL,
  ASSISTANT_TOOL_CALL_STATUS,
  CHAT_ROLE,
  FIND_SOURCES_QUESTION,
  FIND_SOURCES_SOURCE_TYPE,
  FIND_SOURCES_SOURCE_TYPES,
  FIND_SOURCES_YEAR_RANGE,
  FIND_SOURCES_YEAR_RANGES,
  PAPER_RELIABILITY_VALUES,
  type AiRunRef,
  type AssistantCandidate,
  type AssistantOption,
  type FindSourcesSourceType,
  type FindSourcesYearRange,
  type PaperReliability,
  type PaperSearchResult,
  type PaperSearchTaskInput,
  type RunAssistantActionDto,
} from '@moderta/api-contracts/gaia'
import { AiTasks } from '@/ai/ai-tasks.service'
import {
  ASSISTANT_REPOSITORY,
  type AnswerData,
  type AssistantMessageRecord,
  type NewAssistantMessage,
  type QuestionData,
  type ResultsData,
} from '@/research-app/assistant/interfaces/assistant-repository.interface'
import { AssistantRepository } from '@/research-app/assistant/repositories/assistant.repository'
import { AcademicTools, type AcademicTool, type AiStepContext, type ToolContext, type ToolReply } from '@/research-app/assistant/tools/academic-tool'
import type { ResearchRecord } from '@/research-app/research/interfaces/research-repository.interface'
import { SOURCES_REPOSITORY } from '@/research-app/sources/interfaces/sources-repository.interface'
import { SourcesRepository } from '@/research-app/sources/repositories/sources.repository'
import { SourceAdder } from '@/research-app/sources/services/source-adder.service'

const QUESTION_ORDER = [FIND_SOURCES_QUESTION.SUPPORTS, FIND_SOURCES_QUESTION.SOURCE_TYPES, FIND_SOURCES_QUESTION.YEAR_RANGE] as const
type QuestionKey = (typeof QUESTION_ORDER)[number]

const QUESTION_TEXT: Record<QuestionKey, string> = {
  [FIND_SOURCES_QUESTION.SUPPORTS]: 'What should the sources support? Describe the claim or topic in your own words.',
  [FIND_SOURCES_QUESTION.SOURCE_TYPES]: 'What kind of sources do you want?',
  [FIND_SOURCES_QUESTION.YEAR_RANGE]: 'Which publication years should I look at?',
}

// The questions answered by picking a chip. SUPPORTS is answered in the person's own words, so it has none.
const QUESTION_OPTIONS: Record<QuestionKey, AssistantOption[]> = {
  [FIND_SOURCES_QUESTION.SUPPORTS]: [],
  [FIND_SOURCES_QUESTION.SOURCE_TYPES]: FIND_SOURCES_SOURCE_TYPES.map((type) => ({ id: type.value, label: type.label })),
  [FIND_SOURCES_QUESTION.YEAR_RANGE]: FIND_SOURCES_YEAR_RANGES.map((range) => ({ id: range.value, label: range.label })),
}

const RELIABILITIES_BY_SOURCE_TYPE: Record<FindSourcesSourceType, Exclude<PaperReliability, 'unknown'>[]> = {
  [FIND_SOURCES_SOURCE_TYPE.PEER_REVIEWED]: ['peer_reviewed'],
  [FIND_SOURCES_SOURCE_TYPE.REPORTS]: ['report'],
  [FIND_SOURCES_SOURCE_TYPE.ANY]: PAPER_RELIABILITY_VALUES.filter(
    (reliability): reliability is Exclude<PaperReliability, 'unknown'> => reliability !== 'unknown',
  ),
}

/**
 * Find & add sources: asks what the sources should support, which kinds and which years,
 * lets the AI search, then adds the papers the person picks as sources of the research.
 */
@Injectable()
export class FindSourcesTool implements AcademicTool, OnModuleInit {
  readonly id = ASSISTANT_TOOL.FIND_SOURCES

  constructor(
    @Inject(AcademicTools) private readonly tools: AcademicTools,
    @Inject(ASSISTANT_REPOSITORY) private readonly repository: AssistantRepository,
    @Inject(SOURCES_REPOSITORY) private readonly sources: SourcesRepository,
    @Inject(SourceAdder) private readonly sourceAdder: SourceAdder,
    @Inject(AiTasks) private readonly ai: AiTasks,
  ) { }

  onModuleInit(): void {
    this.tools.register(this)
  }

  async start(context: Omit<ToolContext, 'toolCall'> & { toolCallId: string }): Promise<void> {
    const { userId, research, toolCallId, options } = context

    await this.repository.addMany(
      [
        {
          id: toolCallId,
          researchId: research.id,
          role: CHAT_ROLE.PERSON,
          type: ASSISTANT_MESSAGE_TYPE.TOOL_CALL,
          text: 'Find & add sources',
          toolId: this.id,
          status: ASSISTANT_TOOL_CALL_STATUS.AWAITING_USER,
          createdBy: userId,
        },
        this.questionRow(research.id, toolCallId, FIND_SOURCES_QUESTION.SUPPORTS),
      ],
      options,
    )
  }

  async onReply(context: ToolContext, reply: ToolReply): Promise<AiRunRef | null> {
    const { userId, research, toolCall, options } = context
    const rows = await this.repository.findToolCallRows(toolCall.id, options)

    const answered = answeredQuestions(rows)
    const questionKey = QUESTION_ORDER.find((key) => !answered.has(key))
    if (!questionKey) throw new ConflictException(ASSISTANT_ACTION_UNAVAILABLE_MESSAGE)

    const answer = this.readAnswer(questionKey, reply)
    const answerRow: NewAssistantMessage = {
      id: randomUUID(),
      researchId: research.id,
      role: CHAT_ROLE.PERSON,
      type: ASSISTANT_MESSAGE_TYPE.ANSWER,
      text: answer.text,
      toolId: this.id,
      toolCallId: toolCall.id,
      data: { questionKey, optionId: answer.optionId } satisfies AnswerData,
      createdBy: userId,
    }

    const nextQuestion = QUESTION_ORDER[QUESTION_ORDER.indexOf(questionKey) + 1]
    if (nextQuestion) {
      await this.repository.addMany([answerRow, this.questionRow(research.id, toolCall.id, nextQuestion)], options)
      return null
    }

    await this.repository.addMany([answerRow], options)
    answered.set(questionKey, answer)
    const run = await this.ai.send(
      { kind: AI_RUN_KIND.PAPER_SEARCH, taskId: toolCall.id, input: this.toSearchInput(research, answered) },
      research.id,
      options,
    )
    await this.repository.setStatus(toolCall.id, ASSISTANT_TOOL_CALL_STATUS.RUNNING, options)
    return run
  }

  async onAiResult(context: AiStepContext, result: PaperSearchResult): Promise<void> {
    const { researchId, toolCall, options } = context
    const existingDois = new Set(await this.sources.findDois(researchId, options))

    const candidates: AssistantCandidate[] = result.candidates.map((candidate) => ({
      ...candidate,
      candidateId: randomUUID(),
      status: isInResearch(candidate.doi, existingDois) ? ASSISTANT_CANDIDATE_STATUS.ALREADY_IN_RESEARCH : ASSISTANT_CANDIDATE_STATUS.AVAILABLE,
    }))

    const anythingToAdd = candidates.some((candidate) => candidate.status === ASSISTANT_CANDIDATE_STATUS.AVAILABLE)
    const text = candidates.length === 0 ? 'I could not find papers for that. Try again with different words.' : `I found ${candidates.length} papers. Pick the ones to add.`

    await this.repository.addMany(
      [
        {
          id: randomUUID(),
          researchId,
          role: CHAT_ROLE.ASSISTANT,
          type: ASSISTANT_MESSAGE_TYPE.RESULTS,
          text,
          toolId: this.id,
          toolCallId: toolCall.id,
          data: { candidates } satisfies ResultsData,
        },
      ],
      options,
    )
    await this.repository.setStatus(
      toolCall.id,
      anythingToAdd ? ASSISTANT_TOOL_CALL_STATUS.AWAITING_USER : ASSISTANT_TOOL_CALL_STATUS.DONE,
      options,
    )
  }

  async onAiFailure(context: AiStepContext): Promise<void> {
    const { researchId, toolCall, options } = context

    await this.repository.addMany(
      [
        {
          id: randomUUID(),
          researchId,
          role: CHAT_ROLE.ASSISTANT,
          type: ASSISTANT_MESSAGE_TYPE.ERROR,
          text: ASSISTANT_SEARCH_FAILED_MESSAGE,
          toolId: this.id,
          toolCallId: toolCall.id,
        },
      ],
      options,
    )
    await this.repository.setStatus(toolCall.id, ASSISTANT_TOOL_CALL_STATUS.FAILED, options)
  }

  async onAction(context: ToolContext, action: RunAssistantActionDto): Promise<AiRunRef | null> {
    const { userId, research, toolCall, options } = context

    const rows = await this.repository.findToolCallRows(toolCall.id, options)
    const results = rows.find((row) => row.type === ASSISTANT_MESSAGE_TYPE.RESULTS)
    if (!results) throw new ConflictException(ASSISTANT_ACTION_UNAVAILABLE_MESSAGE)

    const candidates = (results.data as ResultsData).candidates
    const picked = action.candidateIds.map((candidateId) => {
      const candidate = candidates.find((item) => item.candidateId === candidateId)
      if (!candidate) throw new BadRequestException(ASSISTANT_CANDIDATE_UNKNOWN_MESSAGE)
      return candidate
    })
    const toAdd = picked.filter((candidate) => candidate.status === ASSISTANT_CANDIDATE_STATUS.AVAILABLE)
    if (toAdd.length === 0) throw new ConflictException(ASSISTANT_ACTION_UNAVAILABLE_MESSAGE)

    await this.sources.lockResearchCreator(research.id, options)

    let lastRun: AiRunRef | null = null

    for (const candidate of toAdd) {
      lastRun = await this.sourceAdder.add( // NOSONAR
        userId,
        research.id,
        {
          sourceId: randomUUID(),
          title: candidate.title,
          authors: candidate.authors,
          venue: candidate.venue,
          year: candidate.year,
          doi: candidate.doi,
          paperUrl: candidate.paperUrl,
          citedByCount: candidate.citedByCount,
        },
        options,
      )
    }

    const addedIds = new Set(toAdd.map((candidate) => candidate.candidateId))
    await this.repository.setData(
      results.id,
      { candidates: candidates.map((candidate) => (addedIds.has(candidate.candidateId) ? { ...candidate, status: ASSISTANT_CANDIDATE_STATUS.ADDED } : candidate)) },
      options,
    )
    await this.repository.addMany(
      [
        {
          id: randomUUID(),
          researchId: research.id,
          role: CHAT_ROLE.ASSISTANT,
          type: ASSISTANT_MESSAGE_TYPE.TEXT,
          text: `Added ${toAdd.length} ${toAdd.length === 1 ? 'source' : 'sources'} to this research. The AI is reading them now.`,
          toolId: this.id,
          toolCallId: toolCall.id,
        },
      ],
      options,
    )
    await this.repository.setStatus(toolCall.id, ASSISTANT_TOOL_CALL_STATUS.DONE, options)

    return lastRun
  }

  private questionRow(researchId: string, toolCallId: string, questionKey: QuestionKey): NewAssistantMessage {
    return {
      id: randomUUID(),
      researchId,
      role: CHAT_ROLE.ASSISTANT,
      type: ASSISTANT_MESSAGE_TYPE.QUESTION,
      text: QUESTION_TEXT[questionKey],
      toolId: this.id,
      toolCallId,
      data: { questionKey, options: QUESTION_OPTIONS[questionKey] } satisfies QuestionData,
    }
  }

  /** Free text for the question asked in words; one of the chips for the others. */
  private readAnswer(questionKey: QuestionKey, reply: ToolReply): { text: string; optionId: string | null } {
    const options = QUESTION_OPTIONS[questionKey]

    if (options.length === 0) {
      if (reply.text === undefined) throw new BadRequestException(ASSISTANT_REPLY_INVALID_MESSAGE)
      return { text: reply.text.trim(), optionId: null }
    }

    const option = options.find((item) => item.id === reply.optionId)
    if (!option) throw new BadRequestException(ASSISTANT_OPTION_UNKNOWN_MESSAGE)
    return { text: option.label, optionId: option.id }
  }

  private toSearchInput(research: ResearchRecord, answers: Map<QuestionKey, { text: string; optionId: string | null }>): PaperSearchTaskInput {
    const supports = answers.get(FIND_SOURCES_QUESTION.SUPPORTS)?.text ?? ''
    const sourceType = answers.get(FIND_SOURCES_QUESTION.SOURCE_TYPES)?.optionId as FindSourcesSourceType
    const yearRange = answers.get(FIND_SOURCES_QUESTION.YEAR_RANGE)?.optionId as FindSourcesYearRange

    return {
      researchId: research.id,
      supports,
      reliability: RELIABILITIES_BY_SOURCE_TYPE[sourceType],
      ...yearRangeFor(yearRange, research),
      limit: ASSISTANT_LIMITS.SEARCH_RESULTS,
    }
  }
}

/** Reads the answers already given from the rows of the tool call. */
function answeredQuestions(rows: AssistantMessageRecord[]): Map<QuestionKey, { text: string; optionId: string | null }> {
  const answered = new Map<QuestionKey, { text: string; optionId: string | null }>()
  for (const row of rows) {
    if (row.type !== ASSISTANT_MESSAGE_TYPE.ANSWER) continue
    const data = row.data as AnswerData
    answered.set(data.questionKey as QuestionKey, { text: row.text, optionId: data.optionId })
  }
  return answered
}

/** DOIs are compared lower-cased: the same paper is written with different capitals. */
function isInResearch(doi: string | null, existingDois: Set<string>): boolean {
  return doi !== null && existingDois.has(doi.trim().toLowerCase())
}

/**
 * Turns the year chip into the years the AI should search.
 * "Last 5 years" counts this year and the four before it, so it covers five calendar years; the end stays open.
 * "This research's years" uses the years set on the research.
 */
function yearRangeFor(range: FindSourcesYearRange, research: ResearchRecord): Pick<PaperSearchTaskInput, 'publicationYearFrom' | 'publicationYearTo'> {
  const thisYear = new Date().getFullYear()

  switch (range) {
    case FIND_SOURCES_YEAR_RANGE.LAST_5_YEARS:
      return { publicationYearFrom: thisYear - 4 }
    case FIND_SOURCES_YEAR_RANGE.LAST_10_YEARS:
      return { publicationYearFrom: thisYear - 9 }
    case FIND_SOURCES_YEAR_RANGE.RESEARCH_RANGE:
      return { publicationYearFrom: research.pubYearFrom, publicationYearTo: research.pubYearTo }
    default:
      return {}
  }
}
