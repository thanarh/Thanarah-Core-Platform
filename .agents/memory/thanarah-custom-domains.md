---
name: Custom clinic domains
description: Replit deployment requirements and Thanarah's per-clinic public host routing.
---

Connecting a clinic's external domain has two separate steps. The workspace owner
must add each hostname to Replit Publishing's Domains settings and use the A and
`replit-verify` records shown there; Replit provides TLS. Thanarah separately
checks its tenant-specific TXT ownership challenge before routing that verified
host to the clinic's published public site. Never invent a CNAME target or mark
the domain live based only on the Thanarah TXT check.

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

**Why:** The user chose to remain on Replit rather than move providers, and the
official deployment guidance confirmed hostnames are attached individually.

**How to apply:** Show clinic subdomains as proposed until their individual
Replit and DNS setup is verified. Never claim wildcard or automatic domain
provisioning.
