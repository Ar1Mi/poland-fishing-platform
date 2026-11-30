#!/usr/bin/env bash
# Local demo stand (docs/manual-testing.md): its own database `lowisko_demo` next to the
# development one, the demo accounts (SEED_DEMO), the showcase data (SEED_SHOWCASE) and the
# OpenStreetMap catalogue (data/waters/poland-osm.csv).
#
#   scripts/demo.sh up [--reset]   everything at once: Node, pnpm, Docker, dependencies, the
#                                  database (filled on the first run or with --reset), API and
#                                  web, then the browser; Ctrl+C or closing the window stops them.
#                                  The launchers demo-start.command / demo-reset.command run it.
#   pnpm demo:reset   recreate lowisko_demo and fill it
#   pnpm demo:api     start the API on lowisko_demo (web: pnpm --filter web dev)
#
# Written for the bash 3.2 of macOS: a .command file opened from Finder runs /bin/bash.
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

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() {
  printf '\n\033[31m%s\033[0m\n' "$*" >&2
  exit 1
}

node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }

# Finder starts the launcher without the shell profile: Homebrew, nvm and Docker are put on the
# PATH here. Node.js 24 comes from nvm (.nvmrc) or, failing that, from Homebrew.
ensure_node() {
  local brew
  for brew in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    if [[ -x "$brew" ]]; then
      eval "$("$brew" shellenv)"
      break
    fi
  done
  export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [[ -s "$NVM_DIR/nvm.sh" ]]; then
    # nvm does not survive `set -u`.
    set +u
    # shellcheck source=/dev/null
    source "$NVM_DIR/nvm.sh"
    nvm install >/dev/null
    nvm use >/dev/null
    set -u
  fi
  if (($(node_major) < 24)) && command -v brew >/dev/null; then
    say "Installing Node.js 24 with Homebrew (once)…"
    brew install node@24
    export PATH="$(brew --prefix node@24)/bin:$PATH"
  fi
  (($(node_major) >= 24)) ||
    fail "Node.js 24 is needed. Install Homebrew (https://brew.sh) or nvm, then start again."
}

# pnpm of package.json (packageManager) through corepack, which comes with Node.js 24.
ensure_pnpm() {
  export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  if ! command -v pnpm >/dev/null; then
    corepack enable pnpm 2>/dev/null || npm install --global "$(node -p 'require("./package.json").packageManager')"
  fi
}

ensure_docker() {
  if ! command -v docker >/dev/null; then
    fail "Docker Desktop is needed: https://www.docker.com/products/docker-desktop/ — install it, open it once, then start again."
  fi
  if ! docker info >/dev/null 2>&1; then
    say "Starting Docker Desktop…"
    open -a Docker || fail "Docker Desktop is not installed in /Applications."
    for _ in $(seq 1 90); do
      docker info >/dev/null 2>&1 && return
      sleep 2
    done
    fail "Docker Desktop did not start in 3 minutes. Open it, wait for «Engine running», start again."
  fi
}

ensure_dependencies() {
  if [[ ! -f node_modules/.modules.yaml || pnpm-lock.yaml -nt node_modules/.modules.yaml ]]; then
    say "Installing dependencies (the first time takes a few minutes)…"
    pnpm install --frozen-lockfile
  fi
}

demo_db_exists() {
  [[ "$(docker compose exec -T db psql -U lowisko -d postgres -tAc \
    "SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'")" == 1 ]]
}

wait_for_url() {
  local url="$1" seconds="$2" log="$3"
  for _ in $(seq 1 "$seconds"); do
    curl -fs -o /dev/null "$url" && return
    sleep 1
  done
  tail -n 30 "$log" >&2
  fail "${url} did not answer in ${seconds} s; the log above is ${log}."
}

API_PID=""
WEB_PID=""
stop_children() {
  trap - EXIT INT TERM HUP
  say "Stopping the API and the web app…"
  local pid
  # pnpm runs node in child processes: whatever listens on the ports was started here (up
  # checked that they were free).
  for pid in $API_PID $WEB_PID $(lsof -ti tcp:3000 -sTCP:LISTEN || true) $(lsof -ti tcp:5173 -sTCP:LISTEN || true); do
    kill "$pid" 2>/dev/null || true
  done
  echo "Stopped. The database keeps running in Docker (docker compose stop db mailpit)."
  exit 0
}

up() {
  ensure_node
  ensure_pnpm
  ensure_docker
  ensure_dependencies
  local port
  for port in 3000 5173; do
    if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then
      fail "Port ${port} is busy (another API or web app is running). Stop it, then start again."
    fi
  done
  docker compose up -d db mailpit
  wait_for_db
  if [[ "${1:-}" == "--reset" ]] || ! demo_db_exists; then
    say "Filling the demo database…"
    reset
  else
    ensure_secrets
  fi

  mkdir -p .demo/logs
  say "Starting the API and the web app…"
  trap stop_children EXIT INT TERM HUP
  bash scripts/demo.sh api >.demo/logs/api.log 2>&1 &
  API_PID=$!
  pnpm --filter web dev >.demo/logs/web.log 2>&1 &
  WEB_PID=$!
  wait_for_url http://localhost:3000/api/v1/health 180 .demo/logs/api.log
  wait_for_url http://localhost:5173 90 .demo/logs/web.log
  # DEMO_NO_BROWSER=1: no browser tab (scripted runs).
  [[ -n "${DEMO_NO_BROWSER:-}" ]] || open http://localhost:5173

  say "Łowisko is running"
  cat <<SUMMARY
  Application   http://localhost:5173
  E-mails       http://localhost:8025   (Mailpit: every e-mail of the app lands here)
  API docs      http://localhost:3000/api/docs
  Password of every demo account: ${SEED_DEMO_PASSWORD}
  Accounts: docs/manual-testing.md (e.g. anna.nowak@lowisko.test, admin.jeziora@lowisko.test,
  superadmin@lowisko.test). Logs: .demo/logs/.

  Press Ctrl+C or close this window to stop.
SUMMARY
  wait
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
  up) up "${2:-}" ;;
  reset) reset ;;
  api) api ;;
  *)
    echo "Usage: scripts/demo.sh up [--reset]|reset|api" >&2
    exit 1
    ;;
esac
