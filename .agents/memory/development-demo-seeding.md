---
name: Development demo seeding
description: Safety constraints when populating the development database for an interactive demo.
---

When an older development database lacks newly introduced clinic permission definitions, add only the missing definitions. Do not run a broad platform-role initializer merely to unblock demo clinic setup.

**Why:** Demo setup encountered an older permission catalog. Broad reference initialization also restores baseline platform role grants, which would exceed permission to create synthetic demo records.

**How to apply:** Preserve existing users and role assignments; bootstrap built-in clinic roles only for the new synthetic clinic. Company CEO/CTO demo identities use their internal roles, not extra platform-administrator grants.

Treat fixture initialization against a remote database as a long-running operation with a durable progress journal.

**Why:** Individual authorized operations can take several seconds; a five-minute foreground timeout interrupted setup between steps.

**How to apply:** Run substantial seeding in the background. After interruption, confirm the process ended and inspect the last write before resuming; an unsaved journal entry does not prove the write failed.
