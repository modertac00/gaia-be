#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Required once after receiving the offline-generated ZIP. Review and commit the resulting lockfile.
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npm ci --no-audit --no-fund
npm run build
npm run build:deploy
npm run test:migrations
npm run test:messaging
python3 -m unittest discover -s test/deploy -p 'test_*.py'
(cd infra && npm ci --no-audit --no-fund && npm test)
