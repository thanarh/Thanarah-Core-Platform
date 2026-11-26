---
name: Mockup preview workflow
description: Runtime constraint for the existing component preview artifact.
---

Use the existing Python preview workflow and static files under the artifact's public previews for this mockup environment. Do not switch its workflow to Vite unless the missing React/Vite packages are deliberately installed and validated.

**Why:** The registered preview workflow serves static pages successfully, while the artifact's React/Vite dependencies are unavailable in the current workspace.

**How to apply:** Keep static preview files on the Python server for this artifact. Use the main application workflow for production UI changes.
