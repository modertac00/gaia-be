# GAIA production deployment — release candidate

## Mandatory first review

Do not run a live release merely because the archive exists. Verify all the CI and external integration gates in `docs/VALIDATION.md`. The existing production DB and queue contents have not been inspected.

## Existing targets

Use the existing shared ECS EC2 ARM64 cluster, bridge networking, Traefik, private RDS `gaia`, runtime `gaia_app`, migration `gaia_migrator`, existing roles, logs and shared queues. Defaults: CPU 256, reservation 512 MiB, hard memory limit 1024 MiB, desired count 1, 100/200 rollout. Schema task 256 CPU, 256/512 MiB. Preserve existing AWS identifiers; review CDK diff before applying only Gaia foundation changes. Do not create new shared infrastructure.

## Protected variables and secrets

Set the original target variables defined in `config/deployment-targets/production.json` in protected GitHub environments. The release branch guard is `feature/web-socket`. Reuse the two existing Supabase JSON secrets through their base Secrets Manager ARNs. Do not delete the old JWT secret until legacy recovery and identity retention are resolved. Never paste actual credentials into GitHub variables.

- `SUPABASE_ANON_KEY_SECRET_ARN`: base ARN of the configuration JSON secret containing `SUPABASE_URL` and `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY_SECRET_ARN`: base ARN of the administration JSON secret containing `SUPABASE_SERVICE_ROLE_KEY`
- `PUBLIC_SIGNUP_ENABLED=false`: default deny; opt in only after product approval
- `PUBLIC_INGRESS_ENABLED=false`, `SQS_ENABLED=false`, `SQS_SUBMISSION_ENABLED=false` on first rollout
- `GAIA_SQS_COMPATIBILITY_APPROVED=false`, `GAIA_PUBLIC_COMPATIBILITY_APPROVED=false` until independently validated

ECS injects each JSON field using `<base-secret-arn>:<json-key>::` in the API container definition. The URL and both keys appear only in its `secrets` array. The ECS execution role reads the two base ARNs; the application uses task-role credentials for SQS, not static AWS keys. Schema tasks inject only the database password. Keep the runtime and migration identities separate. After rotating a secret, start new ECS tasks to receive the updated values.

Before release, confirm that every eligible EC2 host has a connected ECS agent at version 1.37.0 or newer ([ECS JSON-key requirement](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html)). If either secret uses a customer-managed KMS key, identify its exact key ARN and grant the ECS execution role `kms:Decrypt` on that key only. Scope the statement with `kms:ViaService = secretsmanager.ap-south-1.amazonaws.com` and `kms:EncryptionContext:SecretARN` equal to the relevant base secret ARN; confirm the key policy permits the role ([AWS encryption guidance](https://docs.aws.amazon.com/secretsmanager/latest/userguide/security-encryption.html)). Do not grant this to the runtime task role or the GitHub deploy role.

## Deployment order

1. Run PR checks, clean build, smoke tests, CDK tests and image build. Resolve any failures. Inspect existing RDS migration ledger, ownership and legacy research counts with an authorized DBA. Migration 005 intentionally blocks nonempty legacy research and unreconciled Sequelize history. Never bypass this guard.
2. Validate the Supabase project, tenant/role configuration and password-reset redirect. Provision the intended account using `npm run account:create` with protected credentials, or explicitly enroll an existing shared Supabase identity after administrator review. Existing user IDs and ownership require an approved mapping; do not invent one.
3. Review `01 · INFRA` diff. Apply foundation changes only after exact ARN, IAM and resource diff review. Existing CDK stack logical IDs are retained.
4. First cutover only: arrange maintenance, stop accepting legacy submissions, verify all affected shared queue messages and outbox items are completed or safely accounted for; coordinate with Gaia AI owner. Manually drain the legacy Gaia API ECS service to desired/running/pending zero after approval. Do not purge shared queues. The cutover script blocks a running legacy service. Subsequent compatible releases use normal 100/200 rollout.
5. Dispatch `02 · RELEASE` from protected `feature/web-socket` with `DEPLOY`. It builds the ARM64 image, pushes digest, checks AWS account/target and capacity, verifies runtime/migrator login, plans, snapshots if needed, applies migrations as migrator, verifies schema/grants and updates only Gaia service. The first release must be private and SQS disabled. An RDS snapshot is of the whole shared instance, not a Gaia-only restore command.
6. Validate the private task and logs, then run external acceptance tests in a suitable isolated or explicitly approved staging environment. Confirm frontend endpoints and Socket.IO reconnect behavior and Supabase authorization. Verify queue payload compatibility, visibility, retries, duplicate and late deliveries, DLQ and outbox recovery against Gaia AI. Only then set relevant compatibility and enable flags and redeploy. Review first queue consumer enablement separately from new submissions.
7. For subsequent compatible WebSocket revisions, `04 · RECOVERY` permits a known-good task ARN of the same schema generation. Never roll legacy application revisions over a new live schema. Failed first release requires explicit operator recovery; do not restore the shared RDS instance in place. Use an isolated restore and extract approved Gaia data if needed.

## Open blockers

Dependency installation/build and actual DB/Supabase/SQS integration have not been executed successfully in the preparation environment. The result consumer still uses the baseline handler transaction model and needs duplicate-delivery/partial-handler verification before activation. If legacy records exist, a tailored identity/data migration is required; this archive does not fabricate or automatically execute that migration. No live AWS changes were made.
