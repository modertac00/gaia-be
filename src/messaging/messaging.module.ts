import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MessagingController } from './messaging.controller';
import { MessagingRepository } from './messaging.repository';
import { MessagingWorker } from './messaging.worker';
@Module({ imports: [AuthModule], controllers: [MessagingController], providers: [MessagingRepository, MessagingWorker], exports: [MessagingWorker] })
export class MessagingModule {
}
