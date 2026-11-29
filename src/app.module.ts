import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { AuthModule } from './auth/auth.module'
import { DatabaseModule } from './database/database.module'
import { HealthController } from './health.controller'
import { ReadyController } from './ready.controller'
import { InitModule } from './init/init.module'
import { MessagingModule } from './messaging/messaging.module'
import { ResearchModule } from './research/research.module'

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    DatabaseModule,
    AuthModule,
    InitModule,
    ResearchModule,
    MessagingModule,
  ],
  controllers: [HealthController, ReadyController],
})
export class AppModule {}
