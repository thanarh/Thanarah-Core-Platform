# Phase 63 — Disposable MongoDB Recovery Acceptance

**Date:** 2026-12-03  
**Result:** Local synthetic backup and restore acceptance **PASSED**  
**Boundary:** No production connection, data, credential, deployment, or live service was used.

## Scope and setup

- Started two separate MongoDB Community 7.0.17 standalone processes in disposable containers.
- Both servers bound only to `127.0.0.1` on separate loopback ports. Each database directory used container `tmpfs`; no host database volume or external URI was configured.
- Created synthetic central-platform and shared tenant-store databases on the source process, then restored both to the separate target process. No patient-identifying or real clinic data was used.
- Captured documents and index definitions with the MongoDB driver into a disposable logical snapshot, then wrapped the payloads in the existing AES-256-GCM encrypted, HMAC-signed recovery artifact.
- Generated encryption and signing keys in memory for this test only. Removed the temporary databases and artifact directory during cleanup.

## Results

| Check | Result |
|---|---|
| Source and restore target | **PASSED** — distinct local MongoDB processes and ports |
| Databases restored | **2** — platform registry and shared tenant store |
| Documents compared | **6** synthetic documents |
| Index definitions compared | **7**, including MongoDB `_id` indexes |
| Data/index snapshot comparison | **PASSED** — source and restored snapshots matched |
| Source unchanged after restore | **PASSED** — source snapshot hashes remained unchanged |
| Tenant isolation | **PASSED** — tenant A query returned its own record, not tenant B's record; unknown tenant returned none |
| Damaged artifact | **PASSED** — changed encrypted byte was rejected by the artifact checksum |
| Incomplete source set | **PASSED** — partial manifest was refused before restore |
| Recovery manifest | **PASSED** — successful local verification evidence recorded |
| Artifact size | **2,802 bytes** |
| Measured backup time | **27.86 ms** |
| Measured restore time | **48.75 ms** |

The measurements cover only this small local fixture, including logical snapshot capture, artifact encoding, verification, and restore. They are not service-level objectives.

## Verification

- `npm run test:recovery:mongo`: **1 integration test passed** against the two local MongoDB processes; containers and temporary database contents were removed afterward.
- `npx vitest run test/disposable-recovery-artifact.spec.ts test/disposable-mongo-backup-restore.integration.spec.ts`: **4 passed, 1 skipped** when the integration-only environment switch was absent.
- `npm run build` and `npm run type-check`: passed.
- `npm test`: **1,522 passed and 141 skipped** (172 files passed, 13 skipped).
- Damaged and incomplete-artifact rejection paths were exercised during the integration run.

## Limits and next gate

- The test used standalone MongoDB processes, not a replica set or sharded cluster. It does not verify transaction snapshots, oplog-based point-in-time recovery, consistent snapshots during concurrent writes, failover, interruption recovery, network partitions, or restore into a production-equivalent topology.
- The logical fixture contains collections, documents, and indexes. It does not cover collection validators/options, database users and roles, sharding metadata, encryption-at-rest key custody, off-host backup storage, retention, scheduled backup jobs, or operational alerts.
- The test-only restore helper is not a production backup service or runbook. Its one-run in-memory keys and temporary encrypted artifact are not a production key-management design.
- No production RPO/RTO, recovery guarantee, or deployment readiness is claimed. Production provider/topology, transaction profile, recovery objectives, security review, and a separately approved restore target remain open.

The historical Phase 61 and Phase 62 reports remain accurate for their respective dates. The original standalone acceptance above did not test transaction snapshots; the follow-up below adds local replica-set snapshot evidence but still does not provide production-equivalent acceptance.

## Follow-up: Replica-set snapshot recovery

**Date:** 2026-12-03
**Result:** Local transaction-snapshot backup and restore acceptance **PASSED**
**Boundary:** Synthetic data only; no external MongoDB URI, production service, or production data was used.

### Setup

- Started three disposable MongoDB 7.0.17 source members on separate loopback ports as `rs0`, plus a separate loopback standalone restore target.
- Used the existing local host-network test topology with each MongoDB listener bound to `127.0.0.1`; no ports were published and every member used a fresh container `tmpfs`.
- Read the synthetic platform and tenant databases in one MongoDB snapshot transaction. After reading the platform database, a second session committed a majority-acknowledged transaction that changed version markers in both databases before the tenant read.
- The capture contained collection documents and index definitions. Index metadata was inspected outside the read transaction; no index or collection-definition changes were made during the test.
- Generated the artifact encryption and signing keys in memory. The runner removed the source members, target process, synthetic databases, and temporary artifact on exit.

### Results

| Check | Result |
|---|---|
| Replica-set topology | **PASSED** — one primary and two healthy local secondaries |
| Concurrent cross-database write | **PASSED** — majority transaction committed version 1 between the two database reads |
| Snapshot consistency | **PASSED** — both captured version markers remained at 0; live source markers were 1 |
| Restore target | **PASSED** — separate loopback MongoDB process |
| Restored content | **PASSED** — 8 synthetic documents and 9 index definitions matched |
| Tenant isolation | **PASSED** — tenant-filtered lookup returned only its tenant’s synthetic patient |
| Source preservation | **PASSED** — source data and index hashes were unchanged by restore |
| Damaged/incomplete artifacts | **PASSED** — both were rejected before successful restore |
| Artifact size | **3,250 bytes** |
| Measured backup time | **52.27 ms** |
| Measured restore time | **64.67 ms** |

`npm run test:recovery:replicaset` passed 1/1 integration test. The existing standalone compatibility runner, `npm run test:recovery:mongo`, also passed 1/1 after the extension.

### Limits and next gate

- This verifies the local backup-capture and restore fixture against a three-member replica set; it is not an application-wide transaction audit, a production backup service, or a production-equivalent restore.
- The read transaction covered document data across two databases on one replica set. It does not make separate MongoDB clusters atomic. Index and collection metadata were not read in the transaction, and concurrent DDL was not tested.
- The test does not cover failover during capture/restore, interrupted acknowledgements, sharding, point-in-time recovery, large data volumes, independent backup storage, retention, alerts, operational ownership, or managed-service behavior.
- These local measurements do not set RPO/RTO or establish production readiness. The owner still needs to decide recovery objectives, coverage, retention, key custody, alerting, and restore authorization before production recovery can be accepted.

### Revalidation — 2026-12-03

`npm run test:recovery:replicaset` passed again on the three-member loopback
replica set and separate local restore target. This run restored 8 synthetic
documents, compared 9 index definitions, rejected damaged and incomplete
artifacts, and confirmed that a committed majority transaction between the two
database reads did not change the captured snapshot generation (`0` versus live
generation `1`). Measured backup time was 38.65 ms and restore time was 54.96 ms.
These measurements cover only this small local fixture; they are not recovery
objectives or production readiness evidence.
