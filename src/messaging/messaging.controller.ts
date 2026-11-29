import { BadRequestException, Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { MessagingRepository } from './messaging.repository';
@Controller('research')
export class MessagingController {
    constructor(private readonly auth: AuthService, private readonly repo: MessagingRepository) { }
    @Post('ai')
    async create(
    @Headers('authorization')
    auth: string | undefined, 
    @Headers('idempotency-key')
    key: string, 
    @Body()
    body: unknown) { return this.repo.createResearch(await this.auth.getCurrentUserFromAuthorization(auth), body, key); }
    @Post(':researchId/ai/tasks')
    async submit(
    @Headers('authorization')
    auth: string | undefined, 
    @Param('researchId', ParseUUIDPipe)
    researchId: string, 
    @Headers('idempotency-key')
    key: string, 
    @Body()
    body: unknown) { return this.repo.submit(await this.auth.getCurrentUserFromAuthorization(auth), researchId, body, key); }
    @Get(':researchId/ai/tasks')
    async tasks(
    @Headers('authorization')
    auth: string | undefined, 
    @Param('researchId', ParseUUIDPipe)
    researchId: string, 
    @Query('offset')
    offset?: string) { const n = Number(offset ?? 0); if (!Number.isSafeInteger(n) || n < 0 || n > 1000000)
        throw new BadRequestException('Invalid offset'); return this.repo.tasks(await this.auth.getCurrentUserFromAuthorization(auth), researchId, n); }
    @Post(':researchId/ai/tasks/:taskId/retry')
    async retry(
    @Headers('authorization')
    auth: string | undefined, 
    @Param('researchId', ParseUUIDPipe)
    researchId: string, 
    @Param('taskId', ParseUUIDPipe)
    taskId: string, 
    @Headers('idempotency-key')
    key: string) { return this.repo.retryDraft(await this.auth.getCurrentUserFromAuthorization(auth), researchId, taskId, key); }
    @Post(':researchId/ai/tasks/:taskId/apply')
    async apply(
    @Headers('authorization')
    auth: string | undefined, 
    @Param('researchId', ParseUUIDPipe)
    researchId: string, 
    @Param('taskId', ParseUUIDPipe)
    taskId: string) { return this.repo.applyEdit(await this.auth.getCurrentUserFromAuthorization(auth), researchId, taskId); }
    @Get(':researchId/ai/tasks/:taskId')
    async task(
    @Headers('authorization')
    auth: string | undefined, 
    @Param('researchId', ParseUUIDPipe)
    researchId: string, 
    @Param('taskId', ParseUUIDPipe)
    taskId: string) { return this.repo.task(await this.auth.getCurrentUserFromAuthorization(auth), researchId, taskId); }
    @Get(':researchId/ai/results')
    async results(
    @Headers('authorization')
    auth: string | undefined, 
    @Param('researchId', ParseUUIDPipe)
    researchId: string, 
    @Query('offset')
    offset?: string) { const n = Number(offset ?? 0); if (!Number.isSafeInteger(n) || n < 0 || n > 1000000)
        throw new BadRequestException('Invalid offset'); return this.repo.results(await this.auth.getCurrentUserFromAuthorization(auth), researchId, n); }
    @Get(':researchId/ai/overview')
    async overview(
    @Headers('authorization')
    auth: string | undefined, 
    @Param('researchId', ParseUUIDPipe)
    researchId: string) { return this.repo.overview(await this.auth.getCurrentUserFromAuthorization(auth), researchId); }
    @Post(':researchId/ai/evidence/:rowId/accept')
    async accept(
    @Headers('authorization')
    auth: string | undefined, 
    @Param('researchId', ParseUUIDPipe)
    researchId: string, 
    @Param('rowId', ParseUUIDPipe)
    rowId: string) { return this.repo.acceptEvidence(await this.auth.getCurrentUserFromAuthorization(auth), researchId, rowId); }
}
