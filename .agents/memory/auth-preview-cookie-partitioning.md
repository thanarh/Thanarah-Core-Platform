---
name: Replit preview cookie partitioning
description: Keep customer refresh sessions working in embedded Replit previews without weakening production cookie scope.
---

Use `SameSite=None; Secure; Partitioned` refresh cookies only when the app is in development and `REPLIT_DEV_DOMAIN` is present. Keep the configured cookie policy unchanged for local development and production, and use matching attributes when clearing the preview cookie.

**Why:** Replit previews run in an embedded cross-site frame, where strict cookies can be withheld from refresh requests. Applying `SameSite=None` globally would unnecessarily widen cross-site cookie exposure; partitioning limits the preview cookie to its top-level site.

**How to apply:** Detect the Replit preview environment explicitly, require secure transport for the partitioned cookie, and test both issuance and clearing attributes.

For authenticated browser checks against a live preview, let the browser receive the normal login response in its own top-level context rather than installing a saved refresh cookie without its partition metadata.

**Why:** Installing an unpartitioned cookie allowed the first page to open, but refresh then created a second, partitioned cookie. The stale duplicate caused the next workspace navigation to return to sign-in, even though the application cookie policy was correct.

**How to apply:** Perform an ordinary same-origin login request inside the isolated test browser and keep all credential values out of tool output. Do not alter the application's cookie policy to compensate for a test fixture's incorrect cookie installation.
