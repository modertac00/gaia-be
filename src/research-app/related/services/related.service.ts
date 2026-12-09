import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import {
  RESEARCH_STATUS,
  SOURCE_LOCKED_MESSAGE,
  SOURCE_NOT_FOUND_MESSAGE,
  type ReadingListPaperAccepted,
  type RelatedPapers,
} from '@moderta/api-contracts/gaia'
import { TRANSACTION_RUNNER, type TransactionRunner } from '@/common/database/transaction-runner'
import { RELATED_REPOSITORY } from '@/research-app/related/interfaces/related-repository.interface'
import { RelatedRepository } from '@/research-app/related/repositories/related.repository'
import { toRelatedPapers } from '@/research-app/related/utils/related-mapper'
import { ResearchAccess } from '@/research-app/research/services/research-access.service'
import { SourceAdder } from '@/research-app/sources/services/source-adder.service'

@Injectable()
export class RelatedService {
  constructor(
    @Inject(RELATED_REPOSITORY) private readonly repository: RelatedRepository,
    @Inject(TRANSACTION_RUNNER) private readonly transactions: TransactionRunner,
    @Inject(ResearchAccess) private readonly research: ResearchAccess,
    @Inject(SourceAdder) private readonly sourceAdder: SourceAdder,
  ) { }

  async get(userId: string, researchId: string): Promise<RelatedPapers> {
    await this.research.assertVisible(userId, researchId)

    const sourceIds = await this.repository.findResearchSourceIds(researchId)
    const allLinks = await this.repository.findLinks(researchId)
    const links = allLinks.filter((link) => sourceIds.includes(link.fromSourceId) && sourceIds.includes(link.toSourceId))
    const readingList = await this.repository.findReadingList(researchId)
    const timeline = await this.repository.countIncludedByYear(researchId)

    return toRelatedPapers(links, readingList, timeline)
  }

  addReadingListPaper(userId: string, researchId: string, sourceId: string): Promise<ReadingListPaperAccepted> {
    return this.transactions.run(async (options) => {
      const research = await this.research.assertVisible(userId, researchId, options)
      if (research.status === RESEARCH_STATUS.VERIFIED) throw new ConflictException(SOURCE_LOCKED_MESSAGE)

      await this.repository.lockResearch(researchId, options)

      const entry = await this.repository.findReadingListEntry(researchId, sourceId, options)
      if (!entry) throw new NotFoundException(SOURCE_NOT_FOUND_MESSAGE)

      const run = await this.sourceAdder.add(
        userId,
        researchId,
        {
          sourceId,
          title: entry.title,
          authors: entry.authors,
          venue: entry.venue,
          year: entry.year,
          doi: entry.doi,
          paperUrl: entry.paperUrl,
          citedByCount: entry.citedByCount,
        },
        options,
      )
      await this.repository.deleteReadingListEntry(researchId, sourceId, options)

      return { sourceId, run }
    })
  }
}
