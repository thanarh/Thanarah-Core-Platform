---
name: MongoDB cursor session options
description: Bind transactional client sessions to MongoDB find cursors in this workspace.
---

Pass a transaction session when constructing the cursor: `collection.find(filter, { session })`. Do not call `cursor.session(session)`; the installed MongoDB driver returned no such method at runtime.

**Why:** Type checks and the application build did not cover the integration test's driver API call, so the mistake surfaced only when a real replica-set transaction ran.

**How to apply:** For transaction-bound reads, include the session in the `find` options and verify the path with a replica-set integration test.
