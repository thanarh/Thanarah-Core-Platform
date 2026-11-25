---
name: Vitest NODE_ENV
description: Environment override needed when running the complete Vitest suite.
---

Run the full Vitest suite with `NODE_ENV=development` in this workspace. Vitest
normally sets `NODE_ENV=test`, but the application's environment schema rejects
that value during Nest modules imported by integration and dependency-injection
tests.

**Why:** An unqualified full-suite run produced configuration failures before
those tests could execute; using the accepted development value allowed the
complete suite to run.

**How to apply:** Prefix full-suite commands with `NODE_ENV=development`. This
is test-process configuration only; do not alter the app's production settings.
