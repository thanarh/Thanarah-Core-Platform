---
name: Mongo initializer shell environment
description: Development-only Mongo initialization requires an explicit shell environment.
---

**Rule:** Before running a development-only Mongo initializer, confirm the configured database is marked safe for development, then set `NODE_ENV=development` for that command. Do not change shared environment settings just to run a one-off initializer.

**Why:** The application workflow may start in development mode while a separate shell command has no `NODE_ENV`; the initializer correctly fails closed in that case.

**How to apply:** Use the initializer's non-mutating configuration check first. If it confirms a configured development/test database, run the one-off command with `NODE_ENV=development`.
