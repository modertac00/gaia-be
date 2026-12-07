import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common'
import { InjectConnection } from '@nestjs/sequelize'
import { Sequelize } from 'sequelize-typescript'
import { QueryTypes, type Transaction } from 'sequelize'
import { AI_MESSAGE_TYPE, AI_QUEUE_CHANNEL, aiTaskPayloadSchema, type AiTaskPayload } from '@moderta/api-contracts/gaia'
import type { MessageBus } from '@moderta/api-contracts/queue'
import { MESSAGE_BUS } from '@/queue/queue.constants'

/** At-least-once publication. A crash after send but before commit can repeat a message. */
@Injectable()
export class AiOutbox implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AiOutbox.name)
  private timer?: ReturnType<typeof setInterval>
  private inFlight?: Promise<void>
  constructor(@InjectConnection() private readonly db: Sequelize, @Inject(MESSAGE_BUS) private readonly bus: MessageBus) {}

  async enqueue(payload: AiTaskPayload, transaction: Transaction): Promise<void> {
    await this.db.query('INSERT INTO public.gaia_message_outbox(task_id,payload) VALUES ($taskId,CAST($payload AS jsonb))', {
      bind: {taskId: payload.taskId, payload: JSON.stringify(payload)}, transaction,
    })
  }
  onApplicationBootstrap(): void {
    // New submissions and draining are independently controlled; disabled means no publisher runs.
    if (process.env.NODE_ENV === 'production' && process.env.SQS_SUBMISSION_ENABLED !== 'true') return
    this.timer=setInterval(() => {
      if (this.inFlight) return
      this.inFlight=this.flush().catch(() => this.logger.warn('Outbox poll failed; pending rows retained')).finally(() => { this.inFlight=undefined })
    }, 1000)
  }
  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer)
    await this.inFlight
  }
  private async flush(): Promise<void> {
    for(let i=0;i<10;i++) {
      const worked=await this.db.transaction(async transaction => {
        const [row]=await this.db.query<{id:string;payload:unknown;attempts:number}>(
          `SELECT id,payload,attempts FROM public.gaia_message_outbox WHERE published_at IS NULL AND available_at <= now()
           ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`, {type:QueryTypes.SELECT,transaction})
        if(!row) return false
        try {
          const payload=aiTaskPayloadSchema.parse(row.payload)
          await this.bus.publish(AI_QUEUE_CHANNEL.TASKS,{type:AI_MESSAGE_TYPE.TASK_REQUESTED,correlationId:payload.taskId,payload})
          await this.db.query('UPDATE public.gaia_message_outbox SET published_at=now() WHERE id=$id',{bind:{id:row.id},transaction})
        } catch {
          // Bounded retry interval, not destructive deletion. Operators inspect attempts/age.
          await this.db.query(`UPDATE public.gaia_message_outbox SET attempts=attempts+1,available_at=now()+($delay * interval '1 second') WHERE id=$id`,
            {bind:{id:row.id,delay:Math.min(300,2**Math.min(row.attempts+1,8))},transaction})
          this.logger.warn('AI outbox publish failed; retry scheduled')
        }
        return true
      })
      if(!worked) break
    }
  }
}
