import { Module } from '@nestjs/common';
import { MessagingController } from './messaging.controller';
import { MessagingRepository } from './messaging.repository';
import { MessagingWorker } from './messaging.worker';
@Module({ controllers: [MessagingController], providers: [MessagingRepository, MessagingWorker], exports: [MessagingWorker] })
export class MessagingModule {
}
