---
name: Shared Mongo collection identities
description: MongoDB document identifier uniqueness when multiple tenants share one collection.
---

MongoDB enforces `_id` uniqueness across an entire collection, not within each tenant partition. Tests that model multiple tenants in one shared collection must give each document a distinct `_id`, then verify tenant isolation through tenant-scoped list and lookup filters.

**Why:** A storage integration test initially reused one record ID for two tenant documents in the same shared collection; MongoDB correctly rejected the second insert before the tenant-isolation assertions ran.

**How to apply:** When testing shared-collection tenant isolation, use distinct document IDs and confirm that one tenant cannot list or retrieve the other tenant's record.
