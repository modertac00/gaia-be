# Gaia backend — WebSocket application / production enablement

The authoritative application is the supplied `gaia-be-feature-web-socket(1).zip`. The stable AWS deployment snapshot supplies the operational standard, not business functionality. See [DEPLOYMENT_START_HERE.md](DEPLOYMENT_START_HERE.md), [implementation report](docs/PRODUCTION_ENABLEMENT.md) and [validation status](docs/VALIDATION.md).

**Release candidate, not certified for production.** The release gates require successful dependency installation, compilation, actual PostgreSQL and NestJS smoke tests, reviewed live Supabase integration and a real Gaia AI queue round trip. No AWS changes were executed to produce this archive.

## Local development

Node 22, PostgreSQL, and the shared `@moderta/api-contracts` package are required. Copy `.env.example` to `.env` and fill real Supabase development credentials privately. Use a disposable local database; the SQL runner expects a `gaia_app` role (see `scripts/local-db-init.sql`).

```sh
npm ci
npm run build
npm run build:deploy
npm run db:migrate
npm run start:dev
```

For Docker Compose use `docker compose up -d postgres`, then `docker compose run --rm api npm run db:migrate`, then `docker compose up -d api`. Never point this local flow at production. Migration is not a runtime startup operation. Local `QUEUE_DRIVER=memory` does not produce AI answers. API prefix is configured via `API_BASE_PATH`; production routes are `/api/...`, `/health`, `/ready`, and the original Socket.IO path `/socket.io`.

Exports currently return structured content inline. No filesystem storage or S3 infrastructure is introduced. Supabase auth, controllers, response envelopes, mappers, research features and WebSocket contracts are retained; review the limited production reliability changes in the implementation report.
