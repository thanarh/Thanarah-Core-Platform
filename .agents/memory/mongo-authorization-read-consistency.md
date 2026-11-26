---
name: Mongo authorization read consistency
description: Consistency requirement for MongoDB platform role and permission lookups.
---

Any MongoDB implementation of platform authorization must resolve user-role assignments, roles, role-permission assignments, and permissions within one snapshot-read transaction. Prefer a single aggregation with `$lookup` and the transaction session to reduce remote round trips; do not cache authorization across requests or split the reads.

**Why:** The query spans multiple collections, so independent reads can observe a partial grant or revocation. A single aggregation reduces latency without weakening snapshot consistency; caching would delay permission revocation. Mongo transaction support also requires a replica-set-capable target.

**How to apply:** Keep all lookups in the same snapshot transaction and session, and verify the aggregate on the isolated replica-set integration test. Do not substitute independent reads or infer Mongo parity from unit mocks.
