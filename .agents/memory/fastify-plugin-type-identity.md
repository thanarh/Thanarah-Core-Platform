---
name: Fastify plugin type identity
description: Diagnose Fastify plugin type errors caused by duplicate dependency instances after package installation.
---

Keep Nest's Fastify adapter and the application's Fastify plugins resolving to one compatible Fastify package instance. When plugin registration suddenly reports that cookie or multipart decorations are missing, inspect the installed dependency tree and lockfile override before changing application code.

**Why:** Refreshing caret-ranged dependencies created separate Fastify module copies; TypeScript attached plugin declaration augmentations to one copy while Nest referenced another.

**How to apply:** After dependency installation or version alignment, check `npm ls fastify --all` and confirm the lockfile's override is reflected in the installed tree before rebuilding.
