#!/bin/sh
set -eu
if [ "${NODE_ENV:-production}" = production ]; then
  : "${DB_HOST:?required}" "${DB_USERNAME:?required}" "${DB_NAME:?required}" "${DB_PASSWORD:?required}" "${DB_SSL_CA_PATH:?required}"
  test -r "$DB_SSL_CA_PATH"
fi
exec "$@"
