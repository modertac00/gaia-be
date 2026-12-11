import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'
import { AiModule } from '@/ai/ai.module'
import { AssistantController } from '@/research-app/assistant/assistant.controller'
import { PaperSearchHandler } from '@/research-app/assistant/handlers/paper-search.handler'
import { ASSISTANT_REPOSITORY } from '@/research-app/assistant/interfaces/assistant-repository.interface'
import { ResearchAssistantMessageModel } from '@/research-app/assistant/models/research-assistant-message.model'
import { AssistantRepository } from '@/research-app/assistant/repositories/assistant.repository'
import { AssistantService } from '@/research-app/assistant/services/assistant.service'
import { AcademicTools } from '@/research-app/assistant/tools/academic-tool'
import { FindSourcesTool } from '@/research-app/assistant/tools/find-sources.tool'
import { ResearchModule } from '@/research-app/research/research.module'
import { SourcesModule } from '@/research-app/sources/sources.module'

@Module({
  imports: [AiModule, ResearchModule, SourcesModule, SequelizeModule.forFeature([ResearchAssistantMessageModel])],
  controllers: [AssistantController],
  providers: [
    AssistantService,
    AcademicTools,
    FindSourcesTool,
    PaperSearchHandler,
    { provide: ASSISTANT_REPOSITORY, useClass: AssistantRepository },
  ],
})
export class AssistantModule { }
