#!/usr/bin/env bash
# Local demo stand (docs/manual-testing.md): its own database `lowisko_demo` next to the
# development one, the demo accounts (SEED_DEMO), the showcase data (SEED_SHOWCASE) and the
# OpenStreetMap catalogue (data/waters/poland-osm.csv).
#
#   pnpm demo:reset   recreate lowisko_demo and fill it
#   pnpm demo:api     start the API on lowisko_demo (web: pnpm --filter web dev)
#
# The QR signing keys, the JWT secret and the password of the demo accounts are generated once
# into .demo/secrets.env (not in git): QR codes and sessions survive restarts of the API, and
# `reset` prints the password. Delete the file to rotate them; set SEED_DEMO_PASSWORD to choose
# the password yourself (it then wins over the file).
set -euo pipefail
cd "$(dirname "$0")/.."

DB_NAME=lowisko_demo
DATABASE_URL="postgresql://lowisko:lowisko@localhost:5432/${DB_NAME}"
CATALOGUE=data/waters/poland-osm.csv
SECRETS=.demo/secrets.env
CHOSEN_PASSWORD="${SEED_DEMO_PASSWORD:-}"

# Written to a temporary file first: a failed key generation must not leave a half file
# that the next run would take as complete.
ensure_secrets() {
  if [[ ! -f "$SECRETS" ]]; then
    mkdir -p "$(dirname "$SECRETS")"
    local tmp
    tmp="$(mktemp "${SECRETS}.XXXXXX")"
    chmod 600 "$tmp"
    {
      (cd apps/api && node_modules/.bin/tsx src/cli/generate-qr-keys.ts) | sed 's/^/export /'
      echo "export JWT_ACCESS_SECRET=\"$(openssl rand -hex 32)\""
      echo "export SEED_DEMO_PASSWORD=\"demo-$(openssl rand -hex 5)\""
    } >"$tmp"
    mv "$tmp" "$SECRETS"
    echo "Generated ${SECRETS}"
  elif ! grep -q '^export SEED_DEMO_PASSWORD=' "$SECRETS"; then
    # A file from before the password lived there: keep its keys, add the password.
    echo "export SEED_DEMO_PASSWORD=\"demo-$(openssl rand -hex 5)\"" >>"$SECRETS"
  fi
  # shellcheck source=/dev/null
  source "$SECRETS"
  if [[ -n "$CHOSEN_PASSWORD" ]]; then
    export SEED_DEMO_PASSWORD="$CHOSEN_PASSWORD"
  fi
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
  ensure_secrets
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
  echo "Demo database ${DB_NAME} is ready. Password of every demo account: ${SEED_DEMO_PASSWORD}"
  echo "Start it: pnpm demo:api and pnpm --filter web dev"
}

api() {
  ensure_secrets
  # Test payments only (FakePaymentProvider), whatever the root .env says.
  export DATABASE_URL NODE_ENV=development PAYMENTS_PROVIDER=fake \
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
