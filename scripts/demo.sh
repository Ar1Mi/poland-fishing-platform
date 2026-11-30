#!/usr/bin/env bash
# Local demo stand (docs/manual-testing.md): its own database `lowisko_demo` next to the
# development one, the demo accounts (SEED_DEMO), the showcase data (SEED_SHOWCASE) and the
# OpenStreetMap catalogue (data/waters/poland-osm.csv).
#
#   pnpm demo:reset   recreate lowisko_demo and fill it
#   pnpm demo:api     start the API on lowisko_demo (web: pnpm --filter web dev)
#
# The QR signing keys and the JWT secret are generated once into .demo/secrets.env (not in git):
# QR codes and sessions survive restarts of the API. Delete the file to rotate them.
set -euo pipefail
cd "$(dirname "$0")/.."

DB_NAME=lowisko_demo
DATABASE_URL="postgresql://lowisko:lowisko@localhost:5432/${DB_NAME}"
CATALOGUE=data/waters/poland-osm.csv
SECRETS=.demo/secrets.env
# Local stand only: a public deployment sets its own SEED_DEMO_PASSWORD of 16+ characters.
export SEED_DEMO_PASSWORD="${SEED_DEMO_PASSWORD:-Demo-Lowisko-2026}"

ensure_secrets() {
  if [[ -f "$SECRETS" ]]; then
    return
  fi
  mkdir -p "$(dirname "$SECRETS")"
  umask 077
  {
    (cd apps/api && node_modules/.bin/tsx src/cli/generate-qr-keys.ts) | sed 's/^/export /'
    echo "export JWT_ACCESS_SECRET=\"$(openssl rand -hex 32)\""
  } >"$SECRETS"
  echo "Generated ${SECRETS}"
}

wait_for_db() {
  for _ in $(seq 1 30); do
    if docker compose exec -T db pg_isready -U lowisko >/dev/null 2>&1; then
      return
    fi
    sleep 1
  done
  echo "PostgreSQL did not start" >&2
  exit 1
}

reset() {
  docker compose up -d db mailpit
  wait_for_db
  docker compose exec -T db psql -U lowisko -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)" \
    -c "CREATE DATABASE ${DB_NAME}"
  export DATABASE_URL NODE_ENV=development SEED_DEMO=true SEED_SHOWCASE=true
  pnpm --filter api exec prisma migrate deploy
  # Before the seed: the showcase organizations connect waters of the catalogue.
  pnpm --filter api import:waters "${PWD}/${CATALOGUE}"
  pnpm --filter api exec prisma db seed
  ensure_secrets
  echo "Demo database ${DB_NAME} is ready. Start it: pnpm demo:api and pnpm --filter web dev"
}

api() {
  ensure_secrets
  # shellcheck source=/dev/null
  source "$SECRETS"
  export DATABASE_URL NODE_ENV=development \
    API_URL=http://localhost:3000 WEB_URL=http://localhost:5173 \
    SMTP_URL=smtp://localhost:1025 MAIL_FROM='Łowisko <no-reply@lowisko.test>'
  exec pnpm --filter api dev
}

case "${1:-}" in
  reset) reset ;;
  api) api ;;
  *)
    echo "Usage: scripts/demo.sh reset|api" >&2
    exit 1
    ;;
esac
