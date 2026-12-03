#!/usr/bin/env bash
set -Eeuo pipefail

image="mongo:7.0.17"
source_ports=(46381 46382 46383)
target_port=46384
ports=("${source_ports[@]}" "$target_port")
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
  if [[ "$status" != 0 ]]; then
    for container in "${containers[@]}"; do
      echo "MongoDB diagnostics from ${container}:" >&2
      docker logs --tail 20 "$container" >&2 || true
    done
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

wait_for_port() {
  local name="$1"
  local port="$2"
  for _ in $(seq 1 60); do
    if bash -c "exec 3<>/dev/tcp/127.0.0.1/${port}" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  echo "Disposable MongoDB process on loopback port ${port} did not become reachable." >&2
  docker logs "$name" >&2 || true
  return 1
}

for index in "${!source_ports[@]}"; do
  port="${source_ports[$index]}"
  name="thanarah-recovery-rs-${run_id}-${index}"
  docker run --detach --rm \
    --name "$name" \
    --label "thanarah.disposable-recovery.run=${run_id}" \
    --network host \
    --tmpfs /data/db:rw,nosuid,nodev,size=512m \
    "$image" \
    mongod --replSet rs0 --bind_ip 127.0.0.1 --port "$port" --setParameter enableTestCommands=1
  containers+=("$name")
  wait_for_port "$name" "$port"
done

target_name="thanarah-recovery-target-${run_id}"
docker run --detach --rm \
  --name "$target_name" \
  --label "thanarah.disposable-recovery.run=${run_id}" \
  --network host \
  --tmpfs /data/db:rw,nosuid,nodev,size=512m \
  "$image" \
  mongod --bind_ip 127.0.0.1 --port "$target_port"
containers+=("$target_name")
wait_for_port "$target_name" "$target_port"

source_uri="mongodb://127.0.0.1:${source_ports[0]},127.0.0.1:${source_ports[1]},127.0.0.1:${source_ports[2]}/?replicaSet=rs0&retryWrites=true"
target_uri="mongodb://127.0.0.1:${target_port}/?directConnection=true"
echo "Running synthetic recovery with a three-member MongoDB 7.0.17 replica set and a separate local target."
DISPOSABLE_MONGO_RECOVERY_TEST=1 \
DISPOSABLE_MONGO_RECOVERY_REPLICA_SET=1 \
DISPOSABLE_MONGO_RECOVERY_SOURCE_URI="$source_uri" \
DISPOSABLE_MONGO_RECOVERY_TARGET_URI="$target_uri" \
  npx vitest run test/disposable-mongo-backup-restore.integration.spec.ts --reporter=verbose &
test_pid=$!
wait "$test_pid"
test_pid=""
