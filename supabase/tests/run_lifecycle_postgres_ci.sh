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
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -m 700 "$scratch/data" "$scratch/socket"

npm install --prefix "$scratch" --ignore-scripts --no-audit --no-fund --no-package-lock pg@8.16.3
docker pull postgres:17.12-bookworm
docker create --name "$container" --network none --user "$(id -u):$(id -g)" \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  -v "$scratch/data:/var/lib/postgresql/data" -v "$scratch/socket:/run/jh-test" \
  postgres:17.12-bookworm postgres -c "listen_addresses=" -c port=55429 -c unix_socket_directories=/run/jh-test >/dev/null
started=true
docker start "$container" >/dev/null
# The image's initialization postmaster may listen on the socket briefly. The final server is PID 1.
for _ in {1..45}; do
  if test "$(head -n 1 "$scratch/data/postmaster.pid" 2>/dev/null || true)" = 1 &&
    docker exec "$container" pg_isready -q -h /run/jh-test -p 55429 -U postgres -d postgres; then
    break
  fi
  sleep 1
done
docker exec "$container" pg_isready -q -h /run/jh-test -p 55429 -U postgres -d postgres
test "$(head -n 1 "$scratch/data/postmaster.pid")" = 1
JH_TEST_PG_SOCKET="$scratch/socket" JH_TEST_PG_PACKAGE="$scratch/node_modules/pg" \
  node --test supabase/tests/identity_lifecycle_db.test.cjs
