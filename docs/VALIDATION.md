# Validation evidence and remaining release gates

## Executed in preparation environment

- Python deployment/schema-contract tests: **31 passed, 0 failed** (`python3 -m unittest discover -s test/deploy -p 'test_*.py'`). These are local unit/static checks, not AWS validation.
- All active GitHub workflow YAML files parsed using PyYAML; all deploy Python modules parsed using Python AST.
- JavaScript smoke-test syntax checked with `node --check`.
- All local TypeScript source import paths resolved to supplied source files (filesystem check only).
- Root dependency manifest matched lockfile root entries; all direct dependency package records present. This does not establish installability.
- Historical SQL migrations 001–004 verified against the stable archive SHA-256 checksums.
- Model-column coverage checked against frozen schema manifest and static DDL.

## Blocked or not executed

- `npm ci --offline` failed with `ENOTCACHED` for zod 4.6.7. Online `npm ci` attempt did not complete within the available time. Full TypeScript compilation, Jest, CDK synthesis/test execution, Docker image build and actual PostgreSQL integration could not be verified here. No credentials or dependency artifacts were embedded in the ZIP.
- No live AWS, Supabase or Gaia AI operations were performed.
- The real NestJS smoke test is wired into PR/release CI, but **has not run here**. It provisions disposable PostgreSQL identities, migrates twice, verifies ledger current, starts the real application and checks health, prefix and unauthenticated access.
- Nonempty legacy research data or unreconciled Umzug history blocks migration 005. The live production schema and identity inventory are not available. A data migration is still required if legacy research exists; the archive does not claim to solve it.
- The new outbox is at-least-once. Full end-to-end idempotent result application across multiple domain transactions and duplicate/late SQS delivery must be verified and may require targeted application changes. The first rollout disables both queue flags; live SQS must remain off until accepted.

## Before merge / deployment

1. Clean install, compile, run all CI tests (including actual PostgreSQL smoke test), review the SQL schema and CDK diff; build and inspect ARM64 image. Do not suppress failing tests.
2. Validate the existing DB ledger, privileges, TLS, data counts and backup/recovery. If existing research data is present, stop for an approved explicit data/identity migration.
3. Confirm public signup policy and Supabase project, provision or explicitly enroll intended identities; verify roles, token verification, login, refresh, reset, cross-user ownership and WebSocket subscriptions/reconnect/revocation.
4. Verify the shared contract package version against the deployed frontend and Gaia AI, actual SQS transport, queue permissions, result deduplication, retries, visibility, DLQ, shutdown and recovery. Test with production-equivalent infrastructure without publishing unsolicited test jobs to shared production queues.
5. Confirm rollout and recovery plan for legacy-to-WebSocket cutover, including maintenance/drain and no old revision after new writes.
6. Keep public exposure and queue feature switches off until applicable acceptance is complete. Only enable the compatibility approval flags with recorded evidence.

No source branch, production database or AWS account was modified by this preparation task.
