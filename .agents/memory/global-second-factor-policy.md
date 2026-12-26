---
name: Global second-factor policy
description: The owner requested password-only platform and staff authentication while preserving stored factor data.
---

Second-factor enforcement is disabled globally. Keep password checks, session revocation, authorization, audit, temporary-password requirements, email verification, and patient-portal OTP behavior intact.

**Why:** the user requested removing two-factor authentication for everyone and did not want the additional security step. Existing factor enrollment and recovery records were intentionally preserved.

**How to apply:** do not re-enable TOTP or step-up authentication, and do not delete existing factor data, without a new explicit request.
