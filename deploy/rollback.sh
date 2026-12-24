#!/usr/bin/env bash
# CisoAI - swap back to the previous release and rebuild it.
#   bash /opt/cisoai/app/deploy/rollback.sh
# Database schema changes are NOT undone; restore a backup if a migration broke it.
set -euo pipefail
BASE=/opt/cisoai
ENV_FILE=$BASE/.env
[[ -d "$BASE/app.prev" ]] || { echo "No previous release at $BASE/app.prev" >&2; exit 1; }

compose() { docker compose -p cisoai -f "$BASE/app/deploy/docker-compose.prod.yml" --env-file "$ENV_FILE" "$@"; }

mv "$BASE/app" "$BASE/app.rollback-from"
mv "$BASE/app.prev" "$BASE/app"
mv "$BASE/app.rollback-from" "$BASE/app.prev"

compose build api ui
compose up -d --remove-orphans --wait --wait-timeout 300 caddy api worker ui
compose ps
echo "Rolled back. Run rollback.sh again to return to the newer release."
