---
name: Dependency compatibility boundaries
description: Avoid unverified out-of-range dependency overrides while reducing runtime exposure.
---

When addressing transitive advisories, do not force an override outside the parent's declared semver range or apply a major downgrade just because the audit tool offers it. If no compatible upstream fix exists, keep test-only dependencies out of production and report remaining development-only advisories.

**Why:** The user approved replacing Testcontainers after its latest release remained on Archiver 7 and an Archiver 8 override broke file copying at runtime. Direct Docker management removed that vulnerable test-only chain without an unsupported override.

**How to apply:** Avoid reintroducing Testcontainers unless a compatible upstream release is available and its archive-copy API is verified. For other transitive advisories, check the dependency tree and parent semver range; use compatible upgrades or a deliberate tool replacement, not an untested override.
