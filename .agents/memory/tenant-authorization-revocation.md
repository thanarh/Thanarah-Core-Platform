---
name: Tenant authorization revocation
description: Permission checks must observe tenant membership and role revocations promptly.
---

Do not cache successful tenant permission checks by reusable trusted-context identity. Resolve the current membership and permissions for each authorization decision so suspension and role removal apply on the next check.

**Why:** A positive permission cache allowed a previously granted staff permission to survive a membership change and role removal when the same context object was reused.

**How to apply:** Before adding authorization caching, require an explicit scope or complete invalidation/versioning strategy that covers every membership and role write across persistence adapters; otherwise fail closed and re-read.

When one operation evaluates several optional permissions, resolve them together from one current permission snapshot and audit denied candidates. This avoids repeated database round trips without retaining grants across operations.

**Why:** Patient-file summaries need to return only the clinical sections a staff member may read, while keeping revocations immediate and Mongo authorization reads consistent.

**How to apply:** Use the batched resolver within one service operation; do not store its returned grants for the next request.
