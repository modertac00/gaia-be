import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common'
import { AI_RUN_STATUS, AI_SERVICE_UNAVAILABLE_MESSAGE, type AiRunRef, type AiTaskPayload, aiTaskPayloadSchema } from '@moderta/api-contracts/gaia'
import type { RepositoryOptions } from '@/common/database/repository-options'
import { TRANSACTION_RUNNER, type TransactionRunner } from '@/common/database/transaction-runner'
import { AppLogger } from '@/log'
import { AiRuns } from '@/ai/runs/ai-runs.service'
import { KINDS_WITHOUT_RESEARCH } from '@/ai/runs/run-resources'
import { AiOutbox } from '@/ai/ai-outbox.service'

@Injectable()
export class AiTasks {
  constructor(@Inject(AiOutbox) private readonly outbox: AiOutbox, @Inject(AppLogger) private readonly logger: AppLogger,
    @Inject(AiRuns) private readonly runs: AiRuns, @Inject(TRANSACTION_RUNNER) private readonly transactions: TransactionRunner) {}
  async send(task: AiTaskPayload,researchId?:string,options:RepositoryOptions={}):Promise<AiRunRef> {
    if(process.env.NODE_ENV==='production' && process.env.SQS_SUBMISSION_ENABLED!=='true') throw new ServiceUnavailableException(AI_SERVICE_UNAVAILABLE_MESSAGE)
    const payload=aiTaskPayloadSchema.parse(task)
    const persist=async (opts:RepositoryOptions) => {
      if(!opts.transaction) throw Error('Outbox requires a transaction')
      if(!KINDS_WITHOUT_RESEARCH.has(payload.kind)) {
        const id=researchId??('researchId' in payload.input?payload.input.researchId:undefined)
        if(id) await this.runs.recordQueued(id,payload,opts)
        else this.logger.warn(`AI task ${payload.taskId} has no researchId`,'AiTasks')
      }
      await this.outbox.enqueue(payload,opts.transaction)
    }
    if(options.transaction) await persist(options)
    else await this.transactions.run(persist)
    return {id:payload.taskId,kind:payload.kind,status:AI_RUN_STATUS.QUEUED}
  }
}
