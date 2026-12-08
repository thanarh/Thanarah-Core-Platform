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
- No production recovery guarantee or deployment readiness is claimed. The owner-approved targets recorded below are not demonstrated by this historical fixture; production provider/topology, transaction profile, security review, and a separately approved restore target remain open.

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
- These local measurements do not set RPO/RTO or establish production readiness. The owner has since approved initial RPO/RTO and retention objectives in the decision record below; data coverage, key custody, alerting, restore authorization, and production-equivalent evidence remain open.

### Revalidation — 2026-12-03

`npm run test:recovery:replicaset` passed again on the three-member loopback
replica set and separate local restore target. This run restored 8 synthetic
documents, compared 9 index definitions, rejected damaged and incomplete
artifacts, and confirmed that a committed majority transaction between the two
database reads did not change the captured snapshot generation (`0` versus live
generation `1`). Measured backup time was 38.65 ms and restore time was 54.96 ms.
These measurements cover only this small local fixture; they are not recovery
objectives or production readiness evidence.

## Production recovery decision record — pending owner approval

**Decision status:** BLOCKED — the owner approved the service objective values
below, named a technical operator, and specified Saudi Arabia as the desired
recovery-copy country on **2026-12-08**. No production backup or recovery
operation is approved. The local acceptance results above do not supply
production policy values. Do not infer topology, provider, or cost limits from
the fixture.

The table distinguishes owner-approved service objectives from recommended
controls that still need review. Approved objectives are not permission to
configure a provider. Record remaining decisions with dated evidence before any
backup is captured from production or retained outside disposable tests. Do not
put credentials, connection strings, or key material in this record.

| Decision | Approved target or recommended control | Owner decision / evidence |
|---|---|---|
| Business and technical recovery owner; 24/7 escalation contact | Business owner accountable; technical operator coordinates the approved runbook and escalation | **Technical operator named: يوسف — 2026-12-08; business accountability and escalation/contact path remain pending** |
| Production MongoDB provider, version, topology, replica/shard layout, and transaction profile | Select a managed deployment that supports the app's transaction profile, documented TLS validation, and required recovery features; do not infer topology from local replica-set tests | **PENDING — provider and architecture evidence required** |
| Covered databases, tenant stores, metadata, configuration, and exclusions | Inventory central platform and all tenant storage, indexes/options, identity/authorization data, and configuration required to restore service; explicitly document exclusions | **PENDING — inventory and owner approval required** |
| Maximum data loss (RPO), measurement point, and approved objective | No more than 1 hour of acknowledged writes lost; measure from last recoverable point to incident time. Requires a provider capability that can meet it | **OWNER APPROVED — 2026-12-08; capability not yet verified** |
| Maximum service restoration time (RTO), scope, and approved objective | Service restored and verified within 8 hours after incident declaration, covering platform identity and clinic/tenant operations | **OWNER APPROVED — 2026-12-08; capability not yet verified** |
| Backup destination/account, region, residency, network isolation, and separate restore target | Company-controlled account separate from production, in Saudi Arabia, with an isolated non-production restore cluster and no production write route | **Owner specified Saudi Arabia as the desired recovery-copy country — 2026-12-08; provider, account, exact region, isolation design, and restore target remain unselected/unapproved** |
| Backup cadence, retention periods, deletion, legal hold, and immutable-copy requirements | Recovery points at least hourly and 35-day rolling retention; no long-term archive until privacy/legal review sets permitted duration and deletion rules | **OBJECTIVE APPROVED — 2026-12-08; deletion/legal-hold rules and implementation remain pending** |
| Access roles, least privilege, MFA, approval separation, audit, and emergency access | Named operators only; MFA, least privilege, logged access, separate backup/key administration, and two-person approval for restore or export; documented break-glass access | **PENDING — security approval and named roles required** |
| Encryption in transit/at rest, key custodian, key recovery, rotation, and signing-key handling | Provider-managed or company-controlled KMS under company ownership; separate key administration from backup operators; documented recovery and rotation; protect signing keys separately | **PENDING — security approval and custody plan required** |
| Privacy/security review, sensitive-data handling, provider terms, and data residency | Complete independent security/privacy review of health-data scope, residency, provider terms, access, retention, and restore sanitization before off-test storage | **PENDING — review evidence required before off-test storage** |
| Monitoring, failure alerts, escalation, restore authorization, and drill frequency | Alert on missed/failed backups and when recoverable-point age threatens the 1-hour RPO; quarterly restore drill against the approved RTO | **QUARTERLY DRILL OBJECTIVE APPROVED — 2026-12-08; alerts, escalation, and runbook remain pending** |
| Estimated recurring/restore charges and maximum approved spend | Cost estimate must include storage, transfer, point-in-time recovery, retained copies, and restore drills; no default budget is assumed | **PENDING — no spend authorized** |
| Final approver(s), approval date, and evidence reference | Record separate business, operations, security, and privacy approvals where applicable | **Owner approved objectives on 2026-12-08; operations, security, and privacy approvals remain pending** |

### Required release gate

All of the following must be true before production recovery is enabled:

1. The owner has completed and approved every decision above, including named
   operation ownership and explicit RPO/RTO targets. The approved objectives
   define targets only; they do not approve a provider, schedule, or connection.
2. Security and privacy reviewers have approved data scope, residency, access,
   retention/deletion, encryption, and key custody before any backup leaves
   disposable test storage.
3. An isolated restore destination is approved and shown to be separated from
   production writes, with its access and sanitization controls documented.
4. A production-equivalent recovery exercise and operational runbook meet the
   approved objectives; fixture timings are not used as objectives.
5. The service owner approves the cost estimate and explicit spending limit.

Until then, backup scheduling remains disabled; no production recovery source
or target connection may be configured or used; backup data must remain within
disposable tests; and no storage, transfer, or restore charges may be incurred.
The test-only artifact's in-memory encryption/signing keys are not an approved
production key-management design.

### Revalidation — 2026-12-08

`npm run test:recovery:replicaset` passed against a disposable three-member
MongoDB 7.0.17 loopback replica set and a separate local standalone restore
target. The runner used fresh `tmpfs` database directories and synthetic
fixtures only; it did not connect to an external or production database.

| Check | Result |
|---|---|
| Replica-set members | **PASSED** — one primary and two healthy secondaries |
| Concurrent transaction | **PASSED** — majority-acknowledged write committed between the platform and tenant snapshot reads |
| Snapshot consistency | **PASSED** — both captured generation markers remained at `0`; live source markers were `1` |
| Restore comparison | **PASSED** — 8 synthetic documents and 9 index definitions matched across 2 databases |
| Tenant isolation | **PASSED** — tenant-filtered reads returned only the matching synthetic record |
| Source preservation | **PASSED** — source data and index hashes were unchanged after restore |
| Invalid artifacts | **PASSED** — damaged and incomplete recovery artifacts were rejected |
| Artifact size | **3,250 bytes** |
| Measured backup time | **30.77 ms** |
| Measured restore and comparison time | **48.34 ms** |
| Integration test elapsed time | **12.79 seconds** |

These timings cover only this small local fixture. They are not RPO/RTO
measurements and do not establish production readiness.

### Limits

- The snapshot transaction covered document reads across two databases on one
  local replica set. Index definitions were inspected outside that transaction;
  concurrent collection or index changes were not tested.
- This run did not test failover, interruption recovery, network partitions,
  sharding, point-in-time recovery, large data volumes, managed-service
  behavior, independent backup storage, retention, alerts, or operational
  ownership.
- The separate restore target was a local standalone process, not a
  production-equivalent cluster. The fixture does not establish application-wide
  transaction coverage or a production backup service.
- No RPO/RTO targets or production readiness are inferred from this acceptance.
