# Implementation report and decision register

## Approved by user
- D01: Supabase Auth (complete the production integration rather than revert to local auth).
- D02: WebSocket branch is the authoritative application baseline. Existing stable branch is the production deployment reference only.
- D03: Sequelize and its existing TransactionRunner are the single runtime DB architecture; TLS, no synchronization, separate migrations.

## Decisions made for this candidate (review before merge)
- Adopt the proven SQL checksum ledger and preserve historical 001–004 byte-for-byte. Archive the incomplete Umzug migrations outside executable source. 005 contains reviewed model-derived DDL for all application tables; it intentionally blocks a database with legacy research or existing Umzug history. 006 adds the new durable message outbox. No destructive legacy migration is run.
- Keep the latest domain and frontend contract. No restoration of obsolete local auth, old HTTP endpoints or raw-pg MessagingModule. Exports are inline; remove an unused missing storage import, not a functioning storage subsystem.
- Keep shared MessageBus transport. Enqueue task + run in the Sequelize transaction; asynchronous publisher locks pending rows and retries. Some original service flows create domain records before invoking AiTasks; they are not universally atomic with outbox. Result handler logic remains the original implementation. SQS is at-least-once; neither exact-once nor full inbox atomicity is claimed. Duplicate and partial processing are release gates.
- Registration is disabled by default in production to preserve controlled provisioning; the signup API still exists and may be explicitly enabled. Supabase account provisioning is an explicit one-off, not a container startup operation. Existing accounts are not overwritten. No silent legacy identity assignment.
- Use original shared ECS target, no new network, queue, DB or gateway. Retain resource policy and existing CDK identities. The ECS execution role reads the existing Supabase configuration and administration JSON secrets by base ARN; the API task selects `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` by JSON key. Retain the old JWT secret outside this release until recovery review. The release guard uses `feature/web-socket`. First transition requires a drained old service; subsequent compatible releases use normal rollout.
- API prefix follows the stable production route; WebSocket path and business serializers remain original. Readiness is public and tests access to the new schema. No new S3 or persistent file store, since baseline export response is inline.
- Dependencies use the matching lockfile supplied in SQS-fix archive as metadata only; no business code imported from it. The actual install has not completed.

## Important open issues
1. Existing nonempty production data requires verified identity mapping, explicit schema/data migration, preserved legacy status and domain content, and reconciliation of pending AI records. This is deliberately blocked, not solved by placeholder IDs.
2. The latest baseline's result handlers do not share a universal inbox transaction. Some handlers use multiple transactions, and duplicates or late messages may have observable effects. End-to-end acceptance and additional targeted changes may be necessary before enabling queues.
3. WebSocket room lifetime, expiration/revocation behavior, rolling update reconnect and delivery with overlapping tasks need external verification; no Redis or cross-instance fanout was introduced.
4. Production testing has not been completed. The generated DDL and external package interfaces must be validated with the actual dependency set, PostgreSQL, Supabase and AI backend. Do not promote merely from static tests.
