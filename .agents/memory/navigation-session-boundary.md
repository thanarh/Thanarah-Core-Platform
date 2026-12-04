---
name: Clinic navigation session boundary
description: Limits for reusing browser sessions between standalone workspaces.
---

Reuse only short-lived access tokens in volatile browser memory; do not persist tokens or cache tenant grants to make navigation faster. Continue fetching workspaces and enforcing membership, session revocation, and permissions on the server.

**Why:** Repeated refresh rotation accounted for seconds of navigation latency. A 150 ms worker deadline proved unreliable during a real proxied navigation even though an isolated browser test passed. Reusing an old clinic token after a customer-account switch would also show the wrong identity.

**How to apply:** Allow worker startup time and fall back to the normal refresh-cookie path when unsupported or unavailable. Invalidate the navigation identity on account changes, logout, and session clearing across both browser API clients. Verify same-tab navigation with a real login cookie, not a manually injected unpartitioned cookie.
