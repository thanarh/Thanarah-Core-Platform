# Tenant role defaults migration

The built-in tenant role definitions seed new tenants during owner bootstrap. They do not update existing tenant grants automatically at application startup.

The explicit development migration updates the system-role names and permission links for every tenant in the configured development/test MongoDB database. It preserves existing role IDs and assignments, creates any newly defined system roles without assigning them to users, and records each change in the platform audit log. The v6 defaults add report read/export grants to operational, clinical, pharmacy, and finance roles while keeping each report section filtered by its existing data permissions. The v5 defaults added treatment-plan grants to clinical roles. The AI Operator still receives only the clinic assistant; account-manager, support, and patient assistants require their own explicit permissions. A custom role that uses a newly reserved built-in code blocks the migration before any tenant is updated.

The `ADMIN` and `MEMBER` role codes remain stable for existing assignments. Their names and grants change to Clinic Manager and Viewer. Users assigned only those roles lose finance, AI, communications, website, subscription, patient, or appointment permissions that are no longer part of those profiles. Assign specialist roles only after reviewing each person's work.

The script refuses non-development environments, database names that do not look like `dev` or `test`, and MongoDB host names that look production-like. It is not run automatically. First review the read-only impact report:

```sh
npm run build
NODE_ENV=development node scripts/migrate-tenant-role-defaults-dev.cjs --dry-run
```

The dry run does not initialize reference data or write to the database. It reports changes by tenant ordinal and built-in role, including permission additions/removals. The apply mode also refuses to initialize a missing permission catalog; provision that separately before running this role-only migration. Review the report and obtain explicit approval before applying. Then execute it against the configured development/test database:

```sh
NODE_ENV=development node scripts/migrate-tenant-role-defaults-dev.cjs --apply-tenant-role-defaults-v6
```

Do not remove the environment or database-name checks to run this against production. Production migration requires a separate authorization and review.

Finance preparer and approver are separate permission bundles, but users can hold multiple roles. This migration does not enforce mutual exclusion between them.
