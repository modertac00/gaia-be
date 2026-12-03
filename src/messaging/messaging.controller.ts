import { BadRequestException, Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@/common/auth';
import type { AuthenticatedUser } from '@/common/auth/interface/authenticated-user';
import { MessagingRepository } from './messaging.repository';

function parseOffset(offset?: string): number {
    const n = Number(offset ?? 0);
    if (!Number.isSafeInteger(n) || n < 0 || n > 1000000)
        throw new BadRequestException('Invalid offset');
    return n;
}

@Controller('research')
export class MessagingController {
    constructor(private readonly repo: MessagingRepository) { }

    @Post('ai')
    create(@CurrentUser() user: AuthenticatedUser, @Headers('idempotency-key') key: string, @Body() body: unknown) {
        return this.repo.createResearch(user, body, key);
    }

    @Post(':researchId/ai/tasks')
    submit(@CurrentUser() user: AuthenticatedUser, @Param('researchId', ParseUUIDPipe) researchId: string, @Headers('idempotency-key') key: string, @Body() body: unknown) {
        return this.repo.submit(user, researchId, body, key);
    }

    @Get(':researchId/ai/tasks')
    tasks(@CurrentUser() user: AuthenticatedUser, @Param('researchId', ParseUUIDPipe) researchId: string, @Query('offset') offset?: string) {
        return this.repo.tasks(user, researchId, parseOffset(offset));
    }

    @Post(':researchId/ai/tasks/:taskId/retry')
    retry(@CurrentUser() user: AuthenticatedUser, @Param('researchId', ParseUUIDPipe) researchId: string, @Param('taskId', ParseUUIDPipe) taskId: string, @Headers('idempotency-key') key: string) {
        return this.repo.retryDraft(user, researchId, taskId, key);
    }

    @Post(':researchId/ai/tasks/:taskId/apply')
    apply(@CurrentUser() user: AuthenticatedUser, @Param('researchId', ParseUUIDPipe) researchId: string, @Param('taskId', ParseUUIDPipe) taskId: string) {
        return this.repo.applyEdit(user, researchId, taskId);
    }

    @Get(':researchId/ai/tasks/:taskId')
    task(@CurrentUser() user: AuthenticatedUser, @Param('researchId', ParseUUIDPipe) researchId: string, @Param('taskId', ParseUUIDPipe) taskId: string) {
        return this.repo.task(user, researchId, taskId);
    }

    @Get(':researchId/ai/results')
    results(@CurrentUser() user: AuthenticatedUser, @Param('researchId', ParseUUIDPipe) researchId: string, @Query('offset') offset?: string) {
        return this.repo.results(user, researchId, parseOffset(offset));
    }

    @Get(':researchId/ai/overview')
    overview(@CurrentUser() user: AuthenticatedUser, @Param('researchId', ParseUUIDPipe) researchId: string) {
        return this.repo.overview(user, researchId);
    }

    @Post(':researchId/ai/evidence/:rowId/accept')
    accept(@CurrentUser() user: AuthenticatedUser, @Param('researchId', ParseUUIDPipe) researchId: string, @Param('rowId', ParseUUIDPipe) rowId: string) {
        return this.repo.acceptEvidence(user, researchId, rowId);
    }
}
