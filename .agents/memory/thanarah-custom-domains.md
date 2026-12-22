---
name: Custom clinic domains
description: Replit deployment requirements and Thanarah's per-clinic public host routing.
---

When the app is deployed on Replit, connecting a clinic's external domain has
two separate steps. The workspace owner must add each hostname to Replit
Publishing's Domains settings and use the A and `replit-verify` records shown
there; Replit provides TLS. Thanarah separately checks its tenant-specific TXT
ownership challenge before routing that verified host to the clinic's published
public site. Never invent a DNS target or mark the domain live based only on the
Thanarah TXT check.

**Why:** Replit's documented domain flow is deployment-level, while Thanarah
routes public clinic content by verified host. Replit does not document a custom
domain target or automatic multi-tenant domain registration API.

**How to apply:** Keep host-based routing limited to published, active clinic
sites and never use a hostname to create tenant authentication or authorization.
For production setup, use the actual records from Replit Publishing, verify the
Thanarah TXT challenge, and only then test the clinic domain and TLS.

As of 2026-12-17, the user clarified that domain testing requires publishing the
app, adding the hostname in Replit's domain settings, and applying the DNS
records Replit displays. No test domain was provided; the app was not published
and DNS was not changed.

**Why:** The user explicitly clarified the prerequisites and current status.

**How to apply:** Do not claim a clinic domain was verified until a real domain
is provided and the Replit and DNS steps have actually been completed.

As of 2026-12-22, Replit's current deployment flow does not provide a wildcard
TLS certificate. Each clinic subdomain must be added separately in Replit
Publishing and its own displayed DNS records must be applied. Thanarah can
generate and route the hostname, but cannot register it with Replit or change
DNS automatically.

**Why:** The user's earlier Replit-hosting choice applied to that task; later
Render direction superseded it for the current rollout.

**How to apply:** Show clinic subdomains as proposed until their individual
Replit and DNS setup is verified. Never claim wildcard or automatic domain
provisioning.

As of 2026-12-22, the user asked to publish on Render and approved only a
free, test-only Blueprint. Render's custom-domain guidance supports wildcard
domains, but requires the apex domain to point to Render too. The test Blueprint
must use a separate synthetic MongoDB database, omit custom domains, disable
automatic deploys, and never receive production clinic or patient data.

**Why:** The user wants to test Render before changing production DNS; Render's
free web services are explicitly not intended for production and the wildcard
apex requirement can change the root website destination.

**How to apply:** Use the test Blueprint for a separate Render service only.
Before production use, get explicit approval for the production database,
region, exact domain records, and any apex or wildcard DNS change.
