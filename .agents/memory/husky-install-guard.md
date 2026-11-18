---
name: Husky install guard
description: Installing dependencies when the workspace protects Git configuration from package scripts.
---

When dependency installation runs the Husky `prepare` script, the workspace may block its attempt to modify `.git/config`. Setting `HUSKY=0` for the install skips hook installation without weakening or bypassing Git protection.

**Why:** Package installation should not alter protected repository configuration or require an unsafe override.

**How to apply:** If an install fails specifically because Husky cannot update Git config, retry once with `HUSKY=0`; do not use the protected-command bypass.
