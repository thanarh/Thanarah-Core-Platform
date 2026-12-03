---
name: Tenant storage routing reads
description: Consistency boundary for the active-primary tenant storage registry lookups.
---

Active-primary routing lookups read one `tenant_storage_targets` collection and do not combine authorization facts from other collections. A single MongoDB query provides an atomic view of the matching document(s); opening a snapshot transaction for each placement lookup adds avoidable network round trips to every tenant data request. Preserve the fail-closed behavior for multiple active primaries and keep lifecycle writes transactional.

**Why:** The authenticated patient directory measured several seconds per request against development Atlas, and the route made two sequential transactional reads of the same registry collection before reaching tenant data.

**How to apply:** Use direct, trusted, tenant-scoped reads for single-collection storage routing metadata. Retain snapshot transactions for cross-collection role/permission decisions and transactions for registry activation or other writes.
