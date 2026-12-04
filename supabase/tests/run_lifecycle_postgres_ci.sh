#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${RUNNER_TEMP:?Use a disposable runner temp directory}"
test "$(id -u)" -ne 0
scratch=$(mktemp -d "$RUNNER_TEMP/jh-lifecycle-db.XXXXXXXX")
container="jh-lifecycle-db-${scratch##*.}"
started=false
cleanup() {
  local status=$?
  if "$started"; then
    if ! timeout 20 docker rm -fv "$container" >/dev/null; then
      echo "Could not remove the disposable PostgreSQL container." >&2
      exit 1
    fi
  fi
  sudo -n rm -rf -- "$scratch/socket"
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# The runner-owned parent is mode 0700. Only the container's private Unix socket is mounted.
mkdir -m 700 "$scratch/socket"

npm install --prefix "$scratch" --ignore-scripts --no-audit --no-fund --no-package-lock pg@8.16.3
docker pull postgres:17.12-bookworm
docker create --name "$container" --network none \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  --mount "type=bind,src=$scratch/socket,dst=/var/run/postgresql" \
  postgres:17.12-bookworm -c listen_addresses= -p 55429 >/dev/null
started=true
docker start "$container" >/dev/null
ready=false
for _ in {1..45}; do
  if [[ $(docker inspect -f '{{.State.Running}}' "$container") != true ]]; then
    break
  fi
  if docker exec "$container" sh -c '
    [ "$(head -n 1 "$PGDATA/postmaster.pid")" = 1 ] &&
    pg_isready -q -h /var/run/postgresql -p 55429 -U postgres -d postgres
  ' 2>/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
if ! "$ready"; then
  echo "The disposable socket-only PostgreSQL cluster did not start." >&2
  docker logs --tail 20 "$container" >&2
  exit 1
fi
test -S "$scratch/socket/.s.PGSQL.55429"
JH_TEST_PG_SOCKET="$scratch/socket" JH_TEST_PG_PACKAGE="$scratch/node_modules/pg" \
  node --test supabase/tests/identity_lifecycle_db.test.cjs
