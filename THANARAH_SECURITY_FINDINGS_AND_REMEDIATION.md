# Thanarah Security Findings and Remediation

**Updated:** 2026-11-21  
**Disposition:** Current dependency and code scans reported no findings.

## Current scan

- Replit dependency audit: 0 critical, 0 high, 0 moderate, 0 low, 0 informational.
- Replit SAST: 0 findings.
- Replit HoundDog privacy/dataflow scan: 0 findings.
- `npm audit`: 0 vulnerabilities.

These results describe the current scans only; they do not prove the application is free of all security issues.

## Test-tool dependency change

- Removed `testcontainers` and its vulnerable transitive `glob`/`minimatch` chain from the development dependency tree.
- Replaced the legacy Prisma/MySQL integration paths with MongoDB replica-set suites using the existing Docker CLI runner; no test-only container package is required.
- The runner starts three disposable loopback-only MongoDB members sequentially, initializes a replica set before target suites, and removes containers on exit.
- A trial override to Archiver 8 failed the Testcontainers file-copy compatibility check, so it was reverted before removing Testcontainers.

## Verification

- `npm run type-check` and the Nest build passed.
- 18 focused UI and clinical test files passed: 159 tests.
- `npm run test:subscription-portal:mongo` passed all 5 HTTP integration cases against disposable MongoDB, including tenant isolation, permission checks, receipt bytes, monthly amount, and review status.
- `npm run test:phase30` passed the authenticated patient/appointment/encounter flow, browser workspace smoke, recovery checks, and real application restart against the disposable MongoDB replica set.
- `npm run test:phase42` passed all 89 MongoDB integration checks across platform, role/scheduling, doctor scope, control plane, tenant subscription portal, tenant storage, and the compiled application runtime. This includes patient duplicate races and fail-closed behavior for a missing index.
- Test data and containers were disposable; no production database was used.

## Historical note

The findings documented on 2026-11-03 were superseded by the current scan and are not current package counts.
