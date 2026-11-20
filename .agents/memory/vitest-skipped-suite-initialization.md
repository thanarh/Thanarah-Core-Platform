---
name: Optional Vitest suite initialization
description: Keep disabled integration suites from constructing database and browser clients during test registration.
---

`describe.skipIf(condition)` still evaluates its callback to register the suite's tests. Do not construct a database client, browser process, or other external resource at the top of that callback before checking whether the suite is enabled.

**Why:** An opt-in MySQL suite constructed a Prisma client with an undefined URL even though Vitest marked the suite as skipped, which made ordinary Mongo-focused tests fail before execution.

**How to apply:** For optional integration suites, validate the opt-in flag and required configuration first, then return from the suite callback before constructing clients when disabled. Construct external resources only after that guard.
