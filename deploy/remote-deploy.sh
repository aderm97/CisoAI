#!/usr/bin/env bash
# =============================================================================
# CisoAI - server-side deploy of one release tarball (called by deploy.ps1)
#   bash remote-deploy.sh /opt/cisoai/incoming/cisoai-<stamp>.tar.gz
#
# Layout:  /opt/cisoai/.env        production settings (chmod 600)
#          /opt/cisoai/app         current release
#          /opt/cisoai/app.prev    previous release (for rollback.sh)
#          /opt/cisoai/backups     nightly pg_dump files
# Images are built from the new release BEFORE it replaces the running one, so
# a failed build leaves the live site untouched.
# =============================================================================
set -euo pipefail

BASE=/opt/cisoai
ENV_FILE=$BASE/.env
PROJECT=cisoai
TARBALL=${1:?usage: remote-deploy.sh <release.tar.gz>}

log() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31m[fail] %s\033[0m\n' "$*" >&2; exit 1; }

compose() {
  local dir=$1; shift
  docker compose -p "$PROJECT" -f "$dir/deploy/docker-compose.prod.yml" --env-file "$ENV_FILE" "$@"
}

[[ -f "$TARBALL" ]]  || die "Release not found: $TARBALL"
[[ -f "$ENV_FILE" ]] || die "Missing $ENV_FILE - run deploy.ps1 -Action InitEnv (or copy deploy/.env.production.example)."
chmod 600 "$ENV_FILE"
DOMAIN=$(grep -E '^DOMAIN=' "$ENV_FILE" | cut -d= -f2- | tr -d '"'\''\r')
[[ -n "$DOMAIN" ]] || die "DOMAIN is empty in $ENV_FILE"

# -----------------------------------------------------------------------------
log "Unpacking $(basename "$TARBALL")"
# -----------------------------------------------------------------------------
NEW=$BASE/app.new
rm -rf "$NEW"
mkdir -p "$NEW"
tar -xzf "$TARBALL" -C "$NEW"
# Files packed on Windows may carry CRLF line endings.
find "$NEW/deploy" -type f \( -name '*.sh' -o -name 'Caddyfile' \) -exec sed -i 's/\r$//' {} +
chmod +x "$NEW"/deploy/*.sh

compose "$NEW" config -q || die "Compose config is invalid (check $ENV_FILE)."

# -----------------------------------------------------------------------------
log "Building images (the live site keeps running)"
# -----------------------------------------------------------------------------
compose "$NEW" build --pull api ui
compose "$NEW" --profile shell build console-shell   # also the per-org workspace image

# -----------------------------------------------------------------------------
log "Switching to the new release"
# -----------------------------------------------------------------------------
rm -rf "$BASE/app.prev"
if [[ -d "$BASE/app" ]]; then mv "$BASE/app" "$BASE/app.prev"; fi
mv "$NEW" "$BASE/app"
APP=$BASE/app

log "Starting Postgres + Redis"
compose "$APP" up -d --wait postgres redis

log "Applying database schema"
if compgen -G "$APP/prisma/migrations/*/migration.sql" >/dev/null; then
  compose "$APP" run --rm --no-deps api npx --yes prisma@5.22.0 migrate deploy
else
  echo "No migration.sql files in the release - syncing schema with 'prisma db push' (refuses destructive changes)."
  compose "$APP" run --rm --no-deps api npx --yes prisma@5.22.0 db push --skip-generate
fi

log "Starting the application"
if ! compose "$APP" up -d --remove-orphans --wait --wait-timeout 300 caddy api worker ui; then
  compose "$APP" ps
  compose "$APP" logs --tail 80 api worker ui caddy
  die "Services did not become healthy. Roll back with: bash $BASE/app.prev/deploy/rollback.sh"
fi

# -----------------------------------------------------------------------------
log "Housekeeping"
# -----------------------------------------------------------------------------
CRON_LINE="17 3 * * * $APP/deploy/backup.sh >> $BASE/backups/backup.log 2>&1"
( crontab -l 2>/dev/null | grep -vF 'deploy/backup.sh' || true; echo "$CRON_LINE" ) | crontab -
# keep the last 3 uploaded releases
ls -1t "$BASE"/incoming/cisoai-*.tar.gz 2>/dev/null | tail -n +4 | xargs -r rm -f
docker image prune -f >/dev/null

# -----------------------------------------------------------------------------
log "Status"
# -----------------------------------------------------------------------------
compose "$APP" ps
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "https://$DOMAIN/api/health" || true)
echo "https://$DOMAIN/api/health -> HTTP ${code:-no response}"
if [[ "$code" != "200" ]]; then
  echo "(If this is the first deploy, check that $DOMAIN's A record points here; Caddy retries the certificate automatically.)"
fi
