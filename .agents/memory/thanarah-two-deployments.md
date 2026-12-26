---
name: Two live deployments
description: Clinic custom domains are served by Render from GitHub main, not by Replit publishing
---

The Replit published app and the Render service both run this code against the production database. Clinic custom domains point to Render, which auto-deploys from GitHub `main`. The GitHub repository is public.

**Why:** publishing on Replit left the clinic domain on old code, so fixes looked broken there.

**How to apply:** after changing anything clinic-domain visitors see, get the user's approval to push to GitHub, check the commits for secrets or customer data first, and confirm the Render deploy is live.
