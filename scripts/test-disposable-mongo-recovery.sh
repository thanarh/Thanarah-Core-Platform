#!/usr/bin/env bash
set -Eeuo pipefail

image="mongo:7.0.17"
ports=(46281 46282)
run_id="$(date +%s)_$$"
containers=()
test_pid=""

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  if [[ -n "$test_pid" ]] && kill -0 "$test_pid" 2>/dev/null; then
    kill -TERM "$test_pid" 2>/dev/null || true
    wait "$test_pid" 2>/dev/null || true
  fi
  for container in "${containers[@]}"; do
    docker rm -f "$container" >/dev/null 2>&1 || true
  done
  exit "$status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ "${NODE_ENV:-development}" == "production" ]]; then
  echo "Refusing to run disposable recovery acceptance with NODE_ENV=production." >&2
  exit 1
fi

if ! docker image inspect "$image" >/dev/null 2>&1; then
  echo "Required local image $image is missing; pull that exact image before running this test." >&2
  exit 1
fi

for port in "${ports[@]}"; do
  if bash -c "exec 3<>/dev/tcp/127.0.0.1/${port}" >/dev/null 2>&1; then
    echo "Refusing to use occupied loopback port ${port}." >&2
    exit 1
  fi
done

for index in "${!ports[@]}"; do
  port="${ports[$index]}"
  name="thanarah-recovery-${run_id}-${index}"
  docker run --detach --rm \
    --name "$name" \
    --label "thanarah.disposable-recovery.run=${run_id}" \
    --network host \
    --tmpfs /data/db:rw,nosuid,nodev,size=512m \
    "$image" \
    mongod --bind_ip 127.0.0.1 --port "$port"
  containers+=("$name")

  ready=0
  for _ in $(seq 1 60); do
    if bash -c "exec 3<>/dev/tcp/127.0.0.1/${port}" >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 1
  done
  if [[ "$ready" != 1 ]]; then
    echo "Disposable MongoDB process on loopback port ${port} did not become reachable." >&2
    docker logs "$name" >&2 || true
    exit 1
  fi
done

echo "Running synthetic backup/restore against two local MongoDB 7.0.17 standalone processes."
DISPOSABLE_MONGO_RECOVERY_TEST=1 \
DISPOSABLE_MONGO_RECOVERY_SOURCE_URI="mongodb://127.0.0.1:${ports[0]}/?directConnection=true" \
DISPOSABLE_MONGO_RECOVERY_TARGET_URI="mongodb://127.0.0.1:${ports[1]}/?directConnection=true" \
  npx vitest run test/disposable-mongo-backup-restore.integration.spec.ts --reporter=verbose &
test_pid=$!
wait "$test_pid"
test_pid=""
