# Render test service

`render.yaml` defines a **test-only** web service:

- It builds the repository's existing Node.js 22 Dockerfile.
- It uses Render's Free compute plan.
- Automatic deploys are disabled.
- It does not attach `sa.thanarah.com`, a clinic subdomain, or a wildcard domain.
- It prompts for a MongoDB URI and database name instead of storing them in this
  repository, and generates a separate JWT secret.

## Before creating the Blueprint

1. Push the branch containing `render.yaml` to the GitHub repository connected
   to Render.
2. In Render, create a Blueprint from that repository and review the service
   settings before applying them.
3. Use a separate, synthetic test MongoDB database that supports the
   application's transaction requirements. Do not enter the production URI or
   database name. Use TLS and keep certificate validation enabled.
4. Choose a region intentionally. The Blueprint leaves `region` unset, and
   Render defaults to Oregon.
5. Keep the generated test JWT secret in Render; it is not shared with Replit.

After Render creates the service, check `/health` for process liveness and
`/ready` for MongoDB and tenant-storage readiness. A successful `/health` alone
does not prove that clinic storage is usable.

Render documents Free services as unsuitable for production: they spin down
after 15 minutes without inbound traffic and their local filesystem is
ephemeral. Use this service only to test the deployment flow with synthetic
data. Do not use it for a live clinic or patient records.

## Lulu Care production cutover

This test Blueprint does not activate the production clinic. Before cutover,
confirm Lulu Care's production tenant is active, its owner membership is active,
and its MongoDB storage target is ready. Publish the clinic website if it must
be publicly visible.

For Lulu Care alone, add the exact hostname `lulwacare.thanarah.com` to the
production Render service and apply the DNS records Render displays. Do not
change the apex domain or email records as part of that single-subdomain setup.
To route every clinic through a wildcard domain, review Render's additional
requirements first: the apex `thanarah.com` must also point to Render, which can
replace the current root website destination.
