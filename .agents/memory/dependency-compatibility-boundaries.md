---
name: Dependency compatibility boundaries
description: Avoid unverified out-of-range dependency overrides while reducing runtime exposure.
---

When addressing transitive advisories, do not force an override outside the parent's declared semver range or apply a major downgrade just because the audit tool offers it. If no compatible upstream fix exists, keep test-only dependencies out of production and report remaining development-only advisories.

**Why:** The user approved reviewing a dependency correction without forcing versions outside supported compatibility. The current Testcontainers chain has no published compatible fix, while Testcontainers is only used by tests and a manual test script.

**How to apply:** Check the dependency tree and imports before changing versions; restore the parent-supported version, classify test-only packages as development dependencies, then report any residual development audit findings instead of hiding them with an incompatible override.
