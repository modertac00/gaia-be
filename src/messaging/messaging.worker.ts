import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { SQSClient, SendMessageCommand, ReceiveMessageCommand, DeleteMessageCommand, GetQueueAttributesCommand } from '@aws-sdk/client-sqs';
import { messagingConfig } from './config';
import { parseStatus } from './contracts';
import { MessagingRepository } from './messaging.repository';
@Injectable()
export class MessagingWorker implements OnApplicationBootstrap, OnApplicationShutdown {
    private readonly log = new Logger(MessagingWorker.name);
    private readonly cfg = messagingConfig();
    private client?: SQSClient;
    private stopping = false;
    private readonly abort = new AbortController();
    private loops: Promise<void>[] = [];
    private lastPoll = 0;
    private lastPublish = 0;
    constructor(private readonly repo: MessagingRepository) { }
    async onApplicationBootstrap() {
        if (!this.cfg.enabled)
            return;
        this.client = new SQSClient({ region: this.cfg.region, maxAttempts: 3, ...(this.cfg.endpoint ? { endpoint: this.cfg.endpoint, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } } : {}) });
        // No application traffic before the configured queues and credentials are verified.
        for (const url of [this.cfg.jobs, this.cfg.status]) {
            const info = await this.client.send(new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ['QueueArn'] }), { abortSignal: AbortSignal.timeout(15000) });
            if (!this.cfg.endpoint) {
                const [, account, name] = new URL(url).pathname.split('/');
                if (info.Attributes?.QueueArn !== `arn:aws:sqs:${this.cfg.region}:${account}:${name}`) throw new Error('Configured SQS queue ARN does not match URL');
            }
        }
        this.lastPoll = Date.now();
        this.lastPublish = Date.now();
        this.loops = [this.publishLoop(), this.consumeLoop()];
        this.log.log('Gaia SQS worker started');
    }
    health() { return !this.cfg.enabled ? { enabled: false, healthy: true } : { enabled: true, healthy: !this.stopping && Date.now() - this.lastPoll < 90000 && Date.now() - this.lastPublish < 90000 }; }
    async onApplicationShutdown() { this.stopping = true; this.abort.abort(); await Promise.allSettled(this.loops); this.client?.destroy(); }
    private delay(ms: number) { return new Promise<void>(resolve => setTimeout(resolve, ms)); }
    private async publishLoop() {
        while (!this.stopping) {
            try {
                const job = await this.repo.claim();
                if (!job) {
                    this.lastPublish = Date.now();
                    await this.delay(1000);
                    continue;
                }
                try {
                    await this.client!.send(new SendMessageCommand({ QueueUrl: this.cfg.jobs, MessageBody: JSON.stringify(job.envelope) }), { abortSignal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(30000)]) });
                    await this.repo.sent(job.task_id, job.token);
                    this.lastPublish = Date.now();
                    this.log.log(`Published AI task ${job.task_id}`);
                }
                catch {
                    await this.repo.retry(job.task_id, job.token, job.attempts);
                    this.log.warn(`AI publication will retry: ${job.task_id}`);
                    await this.delay(1000);
                }
            }
            catch {
                if (!this.stopping) {
                    this.log.error('Outbox unavailable; retrying');
                    await this.delay(3000);
                }
            }
        }
    }
    private async consumeLoop() {
        while (!this.stopping) {
            try {
                const received = await this.client!.send(new ReceiveMessageCommand({ QueueUrl: this.cfg.status, MaxNumberOfMessages: 1, WaitTimeSeconds: 20, VisibilityTimeout: 300 }), { abortSignal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(35000)]) });
                this.lastPoll = Date.now();
                for (const message of received.Messages ?? []) {
                    if (this.stopping)
                        break;
                    try {
                        if (!message.Body || !message.ReceiptHandle)
                            throw new Error('Missing message fields');
                        const status = parseStatus(message.Body);
                        await this.repo.persist(status);
                        await this.client!.send(new DeleteMessageCommand({ QueueUrl: this.cfg.status, ReceiptHandle: message.ReceiptHandle }), { abortSignal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(15000)]) });
                        this.log.log(`Persisted AI result ${status.taskId} (${status.kind})`);
                    }
                    catch {
                        this.log.warn(`Result not acknowledged; will retry or redrive (SQS message ${message.MessageId ?? 'unknown'})`);
                    }
                }
            }
            catch {
                if (!this.stopping) {
                    this.log.error('SQS status polling failed; retrying');
                    await this.delay(3000);
                }
            }
        }
    }
}
