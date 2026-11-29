# Gaia API — Phase 2 SQS integration

## Release gate (read first)

This source implementation was prepared against the supplied `moderta-ai-backend-dev_ai_sqs` code and its actual Python schemas. It is a review candidate, **not a verified production release**. Registry networking and PostgreSQL were unavailable in the preparation environment. `package.json` now pins the official AWS SDK SQS client (`3.988.0`); the original `package-lock.json` is deliberately preserved rather than inventing dependency metadata. On a network-enabled Node 22 machine, from the repository root:

```bash
bash scripts/prepare-sqs-dependencies.sh
```

Review and commit the regenerated `package-lock.json` before opening a PR. Do not bypass `npm ci`, use an unreviewed lock, or deploy if the build/tests fail. CI includes a disposable PostgreSQL 18 integration test and the SDK-command worker test. No existing AWS resources were changed by this implementation.

## Architecture and ownership

```mermaid
flowchart LR
    FE[Gaia frontend] -->|Authenticated HTTP| API[Gaia API]
    API -->|One DB transaction| DB[(gaia: task + outbox)]
    DB --> PUB[Outbox publisher]
    PUB -->|SendMessage| JOBS[moderta-prod-ai-jobs]
    JOBS -->|ReceiveMessage| AI[Gaia AI worker]
    AI -->|Save/replay result| AIDB[(gaia_ai)]
    AI -->|SendMessage| STATUS[moderta-prod-ai-status]
    STATUS -->|ReceiveMessage| CON[API status consumer]
    CON -->|Commit inbox + projections| DB
    CON -->|DeleteMessage after commit| STATUS
    JOBS -. repeated unacknowledged deliveries .-> JDLQ[moderta-prod-ai-jobs-dlq]
    STATUS -. repeated unacknowledged deliveries .-> SDLQ[moderta-prod-ai-status-dlq]
    FE -->|Poll task/results/overview| API
```

Shared queues and DLQs remain owned by `moderta-backend-infrastructure` (or the existing manual resources until imported). This repository provisions **no queues**, VPCs, routes, RDS instances, or ECS capacity. The API CDK foundation adds only queue-specific runtime IAM grants; the existing execution/deployment roles remain in their established boundaries. Gaia AI's repository and frontend are not modified in this ZIP.

## Queue contract

- Requests: `ai.task.requested`, version 1, sequence 0, `correlationId = taskId`, UUID `messageId`, UTC `occurredAt`. Input contains researchId. The outbox stores the exact serialized envelope and reuses it on retries.
- Results: `ai.task.status`, version 1, sequence 0, `succeeded` with result or `failed` with error. The worker also emits independent result IDs for incremental results. `researchId` may be in payload or result. The API accepts both forms and rejects conflicts.
- All nine implemented AI request kinds are supported at the contract layer. `note_chat` remains unsupported by the AI service. Document read requires a trusted S3 bucket and research-scoped presigned PDF URL; the bucket/upload signing infrastructure is external and the route is disabled until configured.
- The AI contract's conservative 256 KiB request limit is retained. Standard queues can duplicate and reorder messages. Each logical result is deduplicated by stable `taskId` (not `messageId`, which changes on AI replay). The inbox rejects conflicting content for an already handled task ID. Early source/evidence events persist without needing the paper metadata first; related links use the latest `generatedAt`.
- The API never reads the AI database. The AI task outcome may be succeeded with warnings or failed; the API preserves warnings/error and independent partial results. A final outcome may arrive before intermediate messages, so clients should continue retrieving results/overview. No percentage progress or cancellation is invented in v1.

## Database

Additive migration `004_gaia_ai_messaging.sql` creates `gaia_ai_tasks`, `gaia_ai_outbox`, `gaia_ai_results`, `gaia_ai_sources`, `gaia_ai_evidence`, `gaia_ai_related_links`, and `gaia_ai_idempotency`. Existing migrations 001–003 are unchanged. The existing migration ledger and snapshot-before-migrate release pipeline are preserved. Runtime DML grants are explicit. The outbox lease is 90 seconds; SDK calls are bounded and failures retry with capped exponential backoff. The status consumer deletes SQS messages only after the database transaction commits. Invalid/unknown messages remain unacknowledged for controlled redrive; do not purge production queues.

The API projects generated papers into `knowledge_base_papers`, draft section content into existing empty draft note sections (never overwrite existing text automatically), and rich metadata/documents/classification/evidence/related links into the dedicated tables. AI edit proposals are persisted, not automatically accepted. Accepted evidence cannot be resubmitted for extraction or overwritten by late results. New messaging routes are owner-scoped; older CRUD/legacy routes remain as they were. The supplied repository has a single-account constraint; broader multi-tenant authorization remediation is separate.

## HTTP routes (authenticated)

`POST /research/ai` is the new atomic create-and-generate route. Existing `POST /research` and legacy `/research-documents` do not automatically start AI work; this intentional separation avoids breaking existing clients and unexpected Bedrock costs. A frontend must use the new routes to start AI work. Every enqueue or retry request requires a caller-generated UUID `Idempotency-Key` header (reuse for retry of the exact same HTTP request, new key for a new operation). A conflicting payload with the same key returns 409.

| Route | Purpose |
|---|---|
| POST /research/ai | Create research, note, sections, task and outbox in one transaction |
| POST /research/:researchId/ai/tasks | Submit a validated task for an existing owned research |
| GET /research/:researchId/ai/tasks | List requested tasks, offset pagination |
| GET /research/:researchId/ai/tasks/:taskId | Read task state, result or error |
| GET /research/:researchId/ai/results | List incremental and terminal results, offset pagination |
| GET /research/:researchId/ai/overview | Read rich source/evidence/related-links projections |
| POST /research/:researchId/ai/tasks/:taskId/retry | Retry a failed research draft using the exact saved brief and a fresh task ID |
| POST /research/:researchId/ai/tasks/:taskId/apply | Apply a successful edit proposal only if the draft's content has not changed |
| POST /research/:researchId/ai/evidence/:rowId/accept | Accept a ready evidence row |

Example request for atomic creation:

```json
{
  "title": "Remote work and productivity",
  "brief": {
    "researchType": "academic",
    "question": "How does remote work affect employee productivity?",
    "citationStyle": "apa7",
    "publicationYearFrom": 2020,
    "publicationYearTo": 2026,
    "minSources": 2,
    "clarifications": []
  },
  "sections": [
    {"type": "introduction", "heading": "Introduction"},
    {"type": "findings", "heading": "Findings"},
    {"type": "conclusion", "heading": "Conclusion"}
  ]
}
```

Response contains `researchId`, `noteId`, and `task` with ID/kind/state. The API creates real IDs; do not fabricate IDs for production tests. For clarification before a draft, create an owned research record using existing `POST /research`, submit `clarification` with the brief, poll the task, then create its draft note/sections using the existing endpoints and submit `research_created` with their actual IDs. The existing-research route expects `{ "kind": "...", "input": { ... } }`; server injects researchId. The canonical AI types are academic, business, market, sustainability. Existing legacy types remain usable for CRUD; no silent mapping is imposed.

Other supported tasks: paper_search, source_processing, classification, evidence_extraction, source_question, note_section_edit, document_read. Their field constraints mirror the supplied AI schema. A source must belong to the research or be a known reading-list item; other source tasks require research_created to have succeeded and appropriate IDs. One pending mutating task per kind per research is allowed to reduce conflicting updates. New tasks do not automatically regenerate older drafts. A failed draft retries with a new task ID but the same research/section IDs and first brief, as required by AI replay behavior.

## Production environment

The existing CDK config derives the two queue ARNs from `AWS_ACCOUNT_ID`, `AWS_REGION` and the versioned queue names. ECS task generation derives both queue URLs; do not create or manually inject conflicting task definition values. Set these **GitHub `production` environment variables** (not secrets):

| Variable | Initial value | Purpose |
|---|---|---|
| SQS_ENABLED | false | Starts API outbox publisher and status consumer when true |
| SQS_SUBMISSION_ENABLED | false | Allows new HTTP AI jobs when true; requires SQS_ENABLED |
| AI_DOCUMENT_BUCKET | empty | Optional trusted regional S3 bucket for `document_read` |

When running locally only, `QUEUE_ENDPOINT`, `SQS_QUEUE_URL`, `AI_STATUS_QUEUE_URL`, `AWS_REGION` can point to a local SQS emulator. Runtime uses AWS SDK default credentials in ECS; no access keys are necessary. Startup checks queue attributes/ARNs before enabling the loops. `/ready` reports database readiness plus messaging healthy/degraded state; transient queue failures do not cause an ECS restart storm. Polling errors and outbox retries are logged without payloads.

IAM grant on `moderta-gaia-prod-task`:
- jobs: `sqs:SendMessage`, `sqs:GetQueueAttributes`
- status: `sqs:ReceiveMessage`, `sqs:DeleteMessage`, `sqs:ChangeMessageVisibility`, `sqs:GetQueueAttributes`
- no direct DLQ access, no SQS admin actions. The visibility action is reserved for future longer result handling; the current consumer commits short DB transactions using 300s visibility.

## Safe rollout

1. Complete lockfile preparation and all CI checks. Verify the contract cross-check against the AI branch. Run the isolated PostgreSQL and worker tests. Review the API with the backend/frontend owners.
2. Verify the four existing queue attributes, each main queue's redrive policy, encryption, and IAM. Use isolated staging queues for retries and DLQ tests. Do not import/create queues from this repository. Do not attach the old broad policy indefinitely.
3. Run existing `01 · INFRA` in diff mode, confirm changes only add runtime SQS permissions, then deploy foundation with approval. Confirm Gaia AI runtime grants separately. Only remove the old shared IAM policy after queue-specific grants are verified on both roles.
4. Leave both flags false, run existing `02 · RELEASE` with `DEPLOY`. It builds the immutable ARM64 image, plans/snapshots/applies the additive migration, verifies grants, and deploys the same ECS service. Check database and `/ready`.
5. Reconcile the five manually produced status messages from the previous test. They may refer to nonexistent research IDs. Do not purge; identify known test messages and use an approved quarantine/redrive procedure. Enable `SQS_ENABLED=true`, leave `SQS_SUBMISSION_ENABLED=false`; release again. The worker drains any already-recorded outbox rows even when new submission is disabled.
6. Once consumer health and reconciliation are verified, set `SQS_SUBMISSION_ENABLED=true` and release. Start a small authenticated clarification task in staging first, then a real research task through the API, not the CLI. Confirm task IDs match, results persist, jobs/status queue drain, and no unexpected DLQ growth.
7. Integrate frontend with the new task/result routes, then test the complete research flow. The reported Bedrock search-plan output validation problem in the AI backend is separate and still needs a successful end-to-end test.

Rollback: first disable new submission and redeploy; let known in-flight tasks finish if safe. For a hard stop set both flags false and release, or use the existing `04 · RECOVERY` exact healthy task revision. Leave additive DB tables in place. Do not delete queues or restore the shared RDS instance automatically. In-flight SQS messages will return after their visibility timeout; reconcile before re-enabling.

## Deferred decisions and operational limits

- Shared contract package `esm-common-modules` was not supplied. The new local boundary validator mirrors the actual uploaded Python contract; migrate shared public HTTP schemas to the org's contract package after review. The existing active SQL migrator and pg Pool are retained instead of introducing an untested ORM migration in this change.
- Frontend adaptation, actual shared SQS IaC adoption, durable document upload/storage provisioning, live IAM policy simulation, full end-to-end SQS and Bedrock tests, and queue monitoring/retention policies are outside this ZIP. No claim of full production readiness.
- No automatic expiration for submitted tasks, cancellation, or DLQ replay service. Monitor queue age/backlog and the age of queued/submitted task rows; investigate before replay. Consider a DBA-reviewed index for outbox due rows and per-research task/result scans as data grows, and a retention policy for result/outbox/idempotency records.
- Out-of-order projections are protected by stable event identity and timestamps; a complete replay of all old events with newly generated envelopes, changing the research brief, or simultaneous operations of different kinds requires further contract/versioning decisions with the AI team.
