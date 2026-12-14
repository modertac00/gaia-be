import { Controller, Get, ServiceUnavailableException } from '@nestjs/common'
import { InjectConnection } from '@nestjs/sequelize'
import { Sequelize } from 'sequelize-typescript'
import { SkipRequestLog } from '@moderta/core-sdk/logging'
import { Public } from './common/auth'


@SkipRequestLog() // The load balancer calls these every few seconds; failures (5xx) are still logged.
@Controller()
export class HealthController {
  constructor(@InjectConnection() private readonly db: Sequelize) { }
  @Public() @Get('health') getHealth() { return { status: 'ok' } }
  @Public() @Get('ready') async getReady() {
    try { await this.db.query('SELECT 1 FROM public.gaia_message_outbox LIMIT 1'); return { status: 'ready' } }
    catch { throw new ServiceUnavailableException('Database unavailable') }
  }
}
