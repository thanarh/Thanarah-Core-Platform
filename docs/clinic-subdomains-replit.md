# Clinic subdomains on Replit

Each clinic's platform slug is its proposed hostname:

```text
https://<clinic-slug>.thanarah.com
```

The application routes this hostname to the clinic only when its tenant is
`ACTIVE` and its website has a published version. Tenant slugs are unique and
reserved platform names cannot be used as clinic slugs. A hostname does not
grant membership or access to clinic administration.

## One-time setup for each clinic

Replit does not provide a wildcard TLS certificate for this deployment. Connect
each clinic hostname separately:

1. Open the Thanarah deployment's Publishing settings in Replit.
2. Add the exact hostname, such as `north-clinic.thanarah.com`.
3. Copy the DNS records shown by Replit and add those exact records at the DNS
   provider for `thanarah.com`. Do not reuse a record or target from another
   hosting provider.
4. Wait for Replit to confirm the hostname and TLS certificate.
5. Open `https://<clinic-slug>.thanarah.com` and verify that it shows the
   published clinic site.

Adding a clinic in Thanarah generates the proposed hostname but does not add it
to Replit Publishing or change DNS. Until those external steps are complete, the
proposed hostname is not guaranteed to resolve.

## Publishing behavior

Saving or previewing a clinic website does not make it public. Only an active
clinic with a published website is returned by the public hostname route.
Existing verified custom domains continue to use their separate domain
verification and Replit Publishing setup.
