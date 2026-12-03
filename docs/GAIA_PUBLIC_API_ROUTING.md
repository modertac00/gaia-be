# Gaia public HTTPS API — activation runbook

The frontend uses `https://api.research.modertaintelligence.com/api` and origin `https://research.modertaintelligence.com`. The approved route is disabled at runtime until explicitly enabled in the protected GitHub `production` environment. No separate Traefik release, CDK foundation deployment, new IAM permissions, ECS host port exposure, database changes, or queue changes are required by this patch.

## Activation

1. Review and merge the shared infrastructure inventory entry `gaia-api` to `main`. Registry-only changes do not deploy the gateway; pull request CI validates the routing inventory.
2. Commit the updated Gaia API source to its existing deployment branch `aws-sqs-fix`. The release workflow still requires this branch and `DEPLOY` confirmation.
3. In the existing DNS zone, create an A record for `api.research` pointing to the current Traefik public Elastic IP. The supplied infrastructure config records `13.201.160.147`; verify against the current EIP before creating/updating DNS. With Cloudflare use DNS only during issuance. Do not change frontend DNS or ACM validation records. Ensure the shared gateway is healthy, ports 80/443 work, and its existing Let's Encrypt HTTP challenge resolver is enabled.
4. In PowerShell:

```powershell
$REPO = 'modertac00/gaia-be'
gh variable set PUBLIC_INGRESS_ENABLED --repo $REPO --env production --body true
gh workflow run deploy-production.yml --repo $REPO --ref aws-sqs-fix -f confirmation=DEPLOY
```

The production task gets exact host-based TLS labels, port 3001 and `/ready` active health check. Bridge network and `hostPort: 0` remain unchanged. Schema tasks do not get routes. The existing digest, capacity preflight, DB checks, migrations, circuit breaker and SQS flags remain unchanged. No separate route workflow is needed.

## API path and CORS

Production business controllers are under `/api` (for example `POST /api/auth/login`, `GET /api/auth/me`). Root `/health` and `/ready` are retained for ECS and Traefik. Existing internal business clients using root paths must switch to `/api`; local development retains the old root paths by default and can opt into `API_BASE_PATH=api`. Production ECS always injects the version-controlled `API_BASE_PATH` and `CORS_ALLOWED_ORIGINS` values from `config/routing/production.json`. No additional CORS GitHub variable is needed. Only the exact frontend origin receives CORS response headers. Authorization, JSON Content-Type and Idempotency-Key are allowed; cookies/credentialed CORS are not enabled because Gaia uses Bearer tokens. CORS is not authentication; API auth checks are still required.

## Acceptance (after ECS is healthy and DNS is live)

```powershell
curl.exe -fsS https://api.research.modertaintelligence.com/health
curl.exe -fsS https://api.research.modertaintelligence.com/ready
curl.exe -i -X OPTIONS https://api.research.modertaintelligence.com/api/auth/login -H 'Origin: https://research.modertaintelligence.com' -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type,authorization,idempotency-key'
curl.exe -i -X OPTIONS https://api.research.modertaintelligence.com/api/auth/login -H 'Origin: https://untrusted.example' -H 'Access-Control-Request-Method: POST'
curl.exe -i https://api.research.modertaintelligence.com/api/auth/me
```

Expect HTTP 200 for probes (readiness body may report degraded queue health), 204 for allowed preflight with exact Access-Control-Allow-Origin, no allow-origin header for untrusted origin, and HTTP 401 for unauthenticated `/api/auth/me`. Verify actual login and authenticated frontend requests separately. The existing frontend references `/auth/refresh`, which is not implemented in the supplied backend; this routing patch does not add token refresh or change authentication logic.

## Disable or recover

```powershell
gh variable set PUBLIC_INGRESS_ENABLED --repo $REPO --env production --body false
gh workflow run deploy-production.yml --repo $REPO --ref aws-sqs-fix -f confirmation=DEPLOY
```

This registers a private API revision with `traefik.enable=false`. For urgent recovery use `recovery-gaia.yml` with the exact previously healthy **private** Gaia task definition ARN; recovery restores that revision's actual labels, not the current variable value. Keep the variable false to prevent accidental re-exposure on the next release. Align shared inventory if permanently withdrawing approval. Never roll back RDS or shared gateway for this route alone.

## Validation limits

The provided source patch is not a live deployment. Python deployment/registry tests can run offline; real Nest HTTP tests are wired into GitHub CI and require installed npm dependencies. DNS, certificate issuance, ECS target identity and runtime behavior must be verified in AWS after rollout.
