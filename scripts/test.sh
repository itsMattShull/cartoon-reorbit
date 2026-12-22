#!/usr/bin/env bash
# Fast, quiet test runner (see CLAUDE.md). Linux only (Claude Code cloud containers / CI-like boxes).
#
#   scripts/test.sh tests/foo.test.js ...   run just these files
#   scripts/test.sh related PATH ...        run the tests that mention these source files
#   scripts/test.sh                         run everything
#
# Starts a throwaway Postgres and Redis only when a selected file is a *.db.test.js.
# Prints the summary and failures only; the full log path is printed at the end.
set -uo pipefail
cd "$(dirname "$0")/.."

WORK=/var/tmp/reorbit-test
PG_PORT=5544
REDIS_PORT=6399
mkdir -p "$WORK" && chmod 755 "$WORK"
LOG="$WORK/last.log"

files=()
if [ "${1:-}" = "related" ]; then
  shift
  for src in "$@"; do
    name=$(basename "$src"); name="${name%.*}"
    # "end.post" and "index" are shared by many files: match on the parent folder as well.
    case "$name" in end.post|index|event.post|'[id]') name="$(basename "$(dirname "$src")")/$name" ;; esac
    while IFS= read -r f; do files+=("$f"); done < <(grep -lF -- "$name" tests/*.test.js)
  done
  if [ ${#files[@]} -eq 0 ]; then echo "No tests mention: $*"; exit 0; fi
  mapfile -t files < <(printf '%s\n' "${files[@]}" | sort -u)
elif [ $# -gt 0 ]; then
  files=("$@")
else
  files=(tests/*.test.js)
fi
echo "Running ${#files[@]} test file(s)"

start_services() {
  local bin run=()
  bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)
  if [ -z "$bin" ] || ! command -v redis-server >/dev/null; then
    echo "Postgres or Redis is not installed; *.db.test.js files will be skipped."; return 1
  fi
  [ "$(id -u)" = 0 ] && run=(runuser -u postgres --)

  if ! "$bin/pg_isready" -q -h 127.0.0.1 -p $PG_PORT; then
    rm -rf "$WORK/pg"; mkdir -p "$WORK/pg"
    [ "$(id -u)" = 0 ] && chown postgres "$WORK/pg"
    (cd "$WORK/pg" &&
      "${run[@]}" "$bin/initdb" -U postgres -A trust -D "$WORK/pg/data" >/dev/null &&
      "${run[@]}" "$bin/pg_ctl" -D "$WORK/pg/data" -o "-p $PG_PORT -k $WORK/pg" -l "$WORK/pg/log" -w start >/dev/null &&
      "${run[@]}" "$bin/createdb" -U postgres -h 127.0.0.1 -p $PG_PORT reorbit_test) || return 1
  fi
  if ! redis-cli -p $REDIS_PORT ping >/dev/null 2>&1; then
    redis-server --port $REDIS_PORT --daemonize yes --save '' >/dev/null || return 1
    sleep 1
  fi

  export DATABASE_URL="postgresql://postgres@127.0.0.1:$PG_PORT/reorbit_test"
  timeout 120 npx prisma migrate deploy >"$WORK/push.log" 2>&1 || { tail -5 "$WORK/push.log"; return 1; }
  export OWNERSHIP_TEST_DB="$DATABASE_URL" OG_BOARDS_TEST_DB="$DATABASE_URL" OG_TOURNAMENT_TEST_DB="$DATABASE_URL"
  export REDIS_HOST=127.0.0.1 REDIS_PORT
}

if printf '%s\n' "${files[@]}" | grep -q '\.db\.test\.js$'; then
  start_services || echo "Database setup failed; running without it."
fi

# Database tests share one settings row, so files run one at a time when a database is in use.
concurrency=()
[ -n "${OWNERSHIP_TEST_DB:-}" ] && concurrency=(--test-concurrency=1)

SECONDS=0
timeout "${TEST_TIMEOUT:-480}" node --test --test-force-exit --test-timeout=60000 "${concurrency[@]}" \
  --test-reporter=spec "${files[@]}" >"$LOG" 2>&1
status=$?

[ $status -eq 124 ] && echo "TIMED OUT after ${TEST_TIMEOUT:-480}s"
grep -E '^ℹ (tests|pass|fail|skipped|cancelled)' "$LOG"
sed -n '/failing tests:/,$p' "$LOG" | head -60
echo "exit $status in ${SECONDS}s; full log: $LOG"
exit $status
