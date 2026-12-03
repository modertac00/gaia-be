import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common'
import { Pool } from 'pg'
import { MessagingWorker } from './messaging/messaging.worker'
import { DATABASE_POOL } from '@/database/database.tokens'

@Controller('ready')
export class ReadyController {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool, private readonly messaging: MessagingWorker) {}

  @Get()
  async getReadiness() {
    try {
      await this.pool.query('SELECT 1')
      const messaging = this.messaging.health()
      // Keep ECS alive for recoverable queue outages; expose degraded state for monitoring.
      return { status: messaging.healthy ? 'ready' : 'degraded', database: 'ok', messaging }
    } catch {
      throw new ServiceUnavailableException({ status: 'not_ready', database: 'unavailable' })
    }
  }
}
