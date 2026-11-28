---
name: Mongo test-container quota
description: Safe local fallback when Docker storage prevents disposable MongoDB replica-set tests.
---

When Docker cannot provide the disposable MongoDB server because its storage overlay is exhausted but workspace storage is available, use the official MongoDB Community archive for the required version, verify its published SHA-256, and run it only on loopback with unique temporary data directories. Keep the binary, logs, and test data under ignored generated-artifact storage; use unique synthetic databases and remove all temporary files after the run. Never redirect an isolated test to Atlas or production to bypass local limits.

**Why:** Docker storage quotas can be independent of workspace disk. A temporary official binary can run the same local replica set without changing project dependencies or touching an external database. Full browser-backed journeys may also exceed the five-minute foreground shell limit; forced termination can interrupt cleanup.

**How to apply:** Use this only for disposable tests when Docker images are unavailable. Verify the official checksum, bind to `127.0.0.1`, trap process cleanup, and delete the temporary archive, executable, and data after verification. Run long multi-browser journeys as background jobs with a generous check-in so the cleanup trap can finish.
