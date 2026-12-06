---
name: Mongo authorization read consistency
description: Consistency requirement for MongoDB platform role and permission lookups.
---

Any MongoDB implementation of platform authorization must resolve user-role assignments, roles, role-permission assignments, and permissions within one snapshot-read transaction. Prefer a single aggregation with `$lookup` and the transaction session to reduce remote round trips; do not cache authorization across requests or split the reads. Workspace listings may accept a server-returned membership candidate, but the same authorization snapshot must confirm the membership and active tenant before returning permissions. Distinguish an inactive candidate (`null`) from an active membership with no grants (`[]`).

**Why:** The query spans multiple collections, so independent reads can observe a partial grant or revocation. A single aggregation reduces latency without weakening snapshot consistency; caching would delay permission revocation. Collapsing the workspace membership check and effective-permission resolution also removes a duplicate database read while preserving the empty-permission case. Mongo transaction support also requires a replica-set-capable target.

**How to apply:** Keep all lookups in the same snapshot transaction and session, and verify the aggregate on the isolated replica-set integration test. For workspace lists, omit a candidate when the snapshot no longer finds an active membership/tenant, but keep an active candidate whose permission set is empty. Do not substitute independent reads or infer Mongo parity from unit mocks.
