#!/usr/bin/env bash
set -Eeuo pipefail

MODE="${1:-all}"
if [[ "$MODE" != "all" && "$MODE" != "--integration-only" && "$MODE" != "--browser-only" && "$MODE" != "--patient-portal-only" && "$MODE" != "--website-builder-only" ]]; then
  echo "Usage: $0 [--integration-only|--browser-only|--patient-portal-only|--website-builder-only]" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="7.0.17"
ARCHIVE="mongodb-linux-x86_64-ubuntu2204-${VERSION}.tgz"
BASE_URL="https://fastdl.mongodb.org/linux"
PORTS=(45271 45272 45273)
URI="mongodb://127.0.0.1:45271,127.0.0.1:45272,127.0.0.1:45273/?replicaSet=rs0&retryWrites=true"
WORK_DIR="$(mktemp -d "$ROOT/generated-artifacts/customer-journey.XXXXXX")"
PIDS=()
APP_PID=""
PHASE65_DATABASE="phase65_platform_$(date +%s)_$$"

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  if [[ -n "$APP_PID" ]]; then
    kill -TERM "$APP_PID" 2>/dev/null || true
    wait "$APP_PID" 2>/dev/null || true
  fi
  for pid in "${PIDS[@]}"; do
    kill -TERM "$pid" 2>/dev/null || true
  done
  for pid in "${PIDS[@]}"; do
    wait "$pid" 2>/dev/null || true
  done
  if [[ "$WORK_DIR" == "$ROOT/generated-artifacts/customer-journey."* ]]; then
    rm -rf -- "$WORK_DIR"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

for port in "${PORTS[@]}"; do
  if bash -c "exec 3<>/dev/tcp/127.0.0.1/${port}" >/dev/null 2>&1; then
    echo "Refusing to use occupied disposable-test port ${port}." >&2
    exit 1
  fi
done
if [[ "$MODE" != "--integration-only" ]] &&
  bash -c "exec 3<>/dev/tcp/127.0.0.1/5018" >/dev/null 2>&1; then
  echo "Refusing to use occupied disposable browser-test port 5018." >&2
  exit 1
fi

mkdir -p "$WORK_DIR/archive" "$WORK_DIR/data"
curl --fail --location --silent --show-error \
  "$BASE_URL/$ARCHIVE" -o "$WORK_DIR/archive/$ARCHIVE"
curl --fail --location --silent --show-error \
  "$BASE_URL/$ARCHIVE.sha256" -o "$WORK_DIR/archive/$ARCHIVE.sha256"
(
  cd "$WORK_DIR/archive"
  sha256sum --check "$ARCHIVE.sha256"
)
tar -xzf "$WORK_DIR/archive/$ARCHIVE" -C "$WORK_DIR"
MONGOD="$WORK_DIR/mongodb-linux-x86_64-ubuntu2204-${VERSION}/bin/mongod"
if [[ ! -x "$MONGOD" ]]; then
  echo "Verified MongoDB archive did not contain the expected mongod binary." >&2
  exit 1
fi

for port in "${PORTS[@]}"; do
  mkdir -p "$WORK_DIR/data/$port"
  "$MONGOD" \
    --replSet rs0 \
    --bind_ip 127.0.0.1 \
    --port "$port" \
    --dbpath "$WORK_DIR/data/$port" \
    --logpath "$WORK_DIR/mongod-$port.log" \
    --setParameter enableTestCommands=1 &
  PIDS+=("$!")
  ready=0
  for _ in $(seq 1 60); do
    if bash -c "exec 3<>/dev/tcp/127.0.0.1/${port}" >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 1
  done
  if [[ "$ready" != 1 ]]; then
    echo "Temporary MongoDB on loopback port ${port} did not start." >&2
    exit 1
  fi
done

node - "$URI" <<'NODE'
const { MongoClient } = require('mongodb');
const uri = process.argv[2];
const ports = [45271, 45272, 45273];
(async () => {
  const client = new MongoClient('mongodb://127.0.0.1:45271/?directConnection=true');
  try {
    await client.connect();
    await client.db('admin').command({
      replSetInitiate: {
        _id: 'rs0',
        members: ports.map((port, _id) => ({ _id, host: `127.0.0.1:${port}` })),
      },
    });
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline) {
      const status = await client.db('admin').command({ replSetGetStatus: 1 });
      const primary = status.members.filter((member) => member.stateStr === 'PRIMARY').length;
      const secondary = status.members.filter((member) => member.stateStr === 'SECONDARY').length;
      if (primary === 1 && secondary === 2) return;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error('Replica set election timed out.');
  } finally {
    await client.close();
  }
})().catch(() => {
  console.error('Disposable loopback MongoDB replica-set initialization failed.');
  process.exitCode = 1;
});
NODE

cd "$ROOT"
if [[ "$MODE" == "--patient-portal-only" ]]; then
  CUSTOMER_TEST_MONGO_URI="$URI" \
    npx vitest run \
      test/patient-portal.service.spec.ts \
      test/patient-portal.mongo.integration.spec.ts \
      --reporter=verbose
elif [[ "$MODE" != "--browser-only" && "$MODE" != "--website-builder-only" ]]; then
  CUSTOMER_TEST_MONGO_URI="$URI" \
    npx vitest run test/customer-journey.integration.spec.ts --reporter=verbose
fi

if [[ "$MODE" == "--patient-portal-only" ]]; then
  npm run build
  PATIENT_PORTAL_BROWSER_FIXTURE=true CUSTOMER_BROWSER_PORT=5018 \
    node scripts/patient-portal-browser-fixture.cjs &
  APP_PID="$!"
  wait "$APP_PID"
  APP_PID=""
elif [[ "$MODE" == "--website-builder-only" ]]; then
  npm run build
  PHASE65_PLATFORM_MONGO_URI="$URI" \
  PHASE65_PLATFORM_MONGO_DATABASE="$PHASE65_DATABASE" \
    npx vitest run test/mongo-only-runtime.integration.spec.ts --reporter=verbose
elif [[ "$MODE" != "--integration-only" ]]; then
  npm run build
  CUSTOMER_BROWSER_FIXTURE=true CUSTOMER_BROWSER_PORT=5018 node scripts/company-browser-fixture.cjs &
  APP_PID="$!"
  wait "$APP_PID"
  APP_PID=""
fi
