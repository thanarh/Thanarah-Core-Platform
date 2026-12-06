---
name: Mongo readiness checks
description: Keep platform Mongo index verification strict without making repeated readiness probes wait on many serial network round trips.
---

Verify every required index definition, but do not issue dozens of `listIndexes` commands serially on each readiness request. Use bounded concurrency and cache only successful verification for a short interval; keep database reachability and replica-set checks live.

**Why:** a remote development cluster made sequential verification take about 11.5 seconds. Bounded batches and a short positive-only cache brought warm readiness to about 0.3 seconds while preserving fail-closed index checks.

**How to apply:** when readiness or required indexes change, keep the full definition checks, bound concurrent reads to avoid saturating the shared Mongo pool, and test that mismatches fail closed and failed checks are retried. Do not reuse this cache to skip write-time validation or authorization checks.
