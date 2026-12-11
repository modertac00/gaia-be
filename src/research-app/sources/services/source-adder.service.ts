import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AI_RUN_KIND, SOURCE_TIER, type AiRunRef, type SourceProcessingTaskInput } from '@moderta/api-contracts/gaia'
import { AiTasks } from '@/ai/ai-tasks.service'
import type { RepositoryOptions } from '@/common/database/repository-options'
import { ResearchAccess } from '@/research-app/research/services/research-access.service'
import { SOURCES_REPOSITORY } from '@/research-app/sources/interfaces/sources-repository.interface'
import { SourcesRepository } from '@/research-app/sources/repositories/sources.repository'

/** A paper to add to a research, however it was found (reading list, assistant search). */
export interface PaperToAdd {
  sourceId: string
  title: string
  authors: string[]
  venue: string | null
  year: number | null
  doi: string | null
  paperUrl: string | null
  citedByCount: number | null
}

/**
 * The one way a found paper becomes a source of a research: take the next marker, save the source,
 * count it, and ask the AI to process it. Call it inside a transaction, after locking the research.
 */
@Injectable()
export class SourceAdder {
  constructor(
    @Inject(SOURCES_REPOSITORY) private readonly sources: SourcesRepository,
    @Inject(ResearchAccess) private readonly research: ResearchAccess,
    @Inject(AiTasks) private readonly ai: AiTasks,
  ) { }

  async add(userId: string, researchId: string, paper: PaperToAdd, options: RepositoryOptions): Promise<AiRunRef> {
    const marker = await this.sources.nextMarker(researchId, options)

    await this.sources.saveAiPaper(
      researchId,
      {
        id: paper.sourceId,
        marker,
        title: paper.title,
        authors: paper.authors,
        venue: paper.venue,
        publicationYear: paper.year,
        doi: paper.doi,
        url: paper.paperUrl,
        citedByCount: paper.citedByCount === null ? 0 : paper.citedByCount,
        tier: SOURCE_TIER.OTHER,
      },
      userId,
      options,
    )
    await this.research.adjustSourceCounters(researchId, { included: 1 }, options)

    return this.ai.send(
      { kind: AI_RUN_KIND.SOURCE_PROCESSING, taskId: randomUUID(), input: toSourceProcessingInput(researchId, paper, marker) },
      researchId,
      options,
    )
  }
}


function toSourceProcessingInput(researchId: string, paper: PaperToAdd, marker: number): SourceProcessingTaskInput {
  const input: SourceProcessingTaskInput['papers'][number] = {
    paperId: paper.sourceId,
    rowId: randomUUID(),
    marker,
    title: paper.title,
    authors: paper.authors,
  }
  if (paper.doi !== null) input.doi = paper.doi
  if (paper.venue !== null) input.venue = paper.venue
  if (paper.year !== null) input.year = paper.year

  return { researchId, papers: [input] }
}
