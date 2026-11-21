---
name: Dependency compatibility boundaries
description: Avoid unverified out-of-range dependency overrides while reducing runtime exposure.
---

When addressing transitive advisories, do not force an override outside the parent's declared semver range or apply a major downgrade just because the audit tool offers it. If no compatible upstream fix exists, keep test-only dependencies out of production and report remaining development-only advisories.

**Why:** The user approved reviewing dependency corrections without forcing unsupported versions. The latest Testcontainers release still pins Archiver 7; forcing Archiver 8 makes its file-copy path fail at runtime, so the two advisories remain confined to development tooling unless a compatible upstream release or deliberate tool replacement is approved.

**How to apply:** Check the dependency tree and imports before changing versions; smoke-test archive copying when touching Testcontainers' Archiver dependency, restore the parent-supported version on failure, classify test-only packages as development dependencies, and report residual development audit findings rather than hiding them with an incompatible override.
