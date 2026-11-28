---
name: Refresh outage semantics
description: Keep refresh-token infrastructure failures distinct from invalid or expired credentials.
---

Database failures during refresh must return a sanitized service-unavailable response, not an authentication 401. If rotation has not committed, leave the current cookie intact; if it committed before a later identity/role read failed, send the replacement refresh cookie with the 503 so a retry does not present the old token and trigger reuse detection. Failure-injection tests must target the actual MongoDB command the operation issues.

**Why:** A disposable MySQL outage exposed incorrect unauthorized handling. A MongoDB outage after rotation committed exposed a second failure mode: preserving the old cookie alone made the next retry look like token reuse.

**How to apply:** Keep infrastructure failures outside credential-error handling. Test failures both during rotation and after commit; for the latter, verify the 503 sets the replacement cookie and the subsequent retry succeeds. Scope failpoints to the relevant client and exact command, clear them in `finally`, and verify reads recover.
