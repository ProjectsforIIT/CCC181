#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${RUNNER_TEMP:?Use a disposable runner temp directory}"
test "$(id -u)" -ne 0
suite=${1:-lifecycle}
case "$suite" in lifecycle|sprint-2) ;; *) exit 2 ;; esac
scratch=$(mktemp -d "$RUNNER_TEMP/jh-lifecycle-db.XXXXXXXX")
container="jh-lifecycle-db-${scratch##*.}"
rest_container=""
started=false
cleanup() {
  local status=$?
  if [[ -n "$rest_container" ]] && ! timeout 20 docker rm -v "$rest_container" >/dev/null; then
    echo "Could not remove the disposable PostgREST extraction container." >&2
    status=1
  fi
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
export JH_TEST_PG_SOCKET="$scratch/socket" JH_TEST_PG_PACKAGE="$scratch/node_modules/pg"
if [[ "$suite" == sprint-2 ]]; then
  # Extract the known static binary without starting the image or giving it credentials.
  rest_container=$(docker create --network none \
    ghcr.io/supabase/postgrest@sha256:5ce030c153500fe90ba157da4da8ba99ab51d3bc7b95e071bd0b544b67a632f7)
  docker cp "$rest_container:/bin/postgrest" "$scratch/postgrest"
  test "$("$scratch/postgrest" --version)" = "PostgREST 16.6"
  JH_TEST_POSTGREST="$scratch/postgrest" node --test supabase/tests/sprint_2_backend.test.cjs
else
  node --test supabase/tests/identity_lifecycle_db.test.cjs
fi
