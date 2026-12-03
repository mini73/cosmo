#!/bin/sh
set -eu
cd "$(dirname "$0")"
if docker image inspect gyeol-local-search:g0 >/dev/null 2>&1; then
    exec docker compose --profile semantic up -d --build --pull never "$@"
fi
exec docker compose up -d --build --pull never "$@"
