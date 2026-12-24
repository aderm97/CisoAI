#!/usr/bin/env bash
# CisoAI - nightly Postgres dump (installed into the deploy user's crontab by
# remote-deploy.sh). Restore with:
#   docker compose -p cisoai -f /opt/cisoai/app/deploy/docker-compose.prod.yml --env-file /opt/cisoai/.env \
#     exec -T postgres pg_restore -U tygr -d tygr --clean --if-exists < /opt/cisoai/backups/db-<stamp>.dump
# These files stay on the VPS: copy them off-box too (or enable Hostinger backups).
set -euo pipefail
BASE=/opt/cisoai
ENV_FILE=$BASE/.env
KEEP_DAYS=${KEEP_DAYS:-7}

getenv() { grep -E "^$1=" "$ENV_FILE" | cut -d= -f2- | tr -d '"'\''\r'; }
PGUSER=$(getenv POSTGRES_USER); PGUSER=${PGUSER:-tygr}
PGDB=$(getenv POSTGRES_DB);     PGDB=${PGDB:-tygr}

stamp=$(date +%F-%H%M)
out=$BASE/backups/db-$stamp.dump
tmp=$out.partial

docker compose -p cisoai -f "$BASE/app/deploy/docker-compose.prod.yml" --env-file "$ENV_FILE" \
  exec -T postgres pg_dump -U "$PGUSER" -d "$PGDB" --format=custom >"$tmp"
mv "$tmp" "$out"
chmod 600 "$out"
find "$BASE/backups" -name 'db-*.dump' -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) backup ok: $out ($(du -h "$out" | cut -f1))"
