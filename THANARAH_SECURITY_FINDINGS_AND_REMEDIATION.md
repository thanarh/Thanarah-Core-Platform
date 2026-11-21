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
- Replaced it with `scripts/disposable-docker.cjs`, using the existing Docker CLI and no additional package.
- The helper requires the explicitly selected local Docker socket, binds service ports to loopback, uses host networking only for short-lived MySQL dump/restore utilities, redacts environment values from Docker errors, and removes containers during cleanup.
- A trial override to Archiver 8 failed the Testcontainers file-copy compatibility check, so it was reverted before removing Testcontainers.

## Verification and remaining blockers

- Type checking and Nest build passed.
- 18 focused UI and clinical test files passed: 159 tests.
- Docker helper smoke checks passed for readiness detection, dynamic port mapping, and file copy in both directions; no test containers remained afterward.
- The focused phase 30 integration setup started MongoDB and MySQL and applied migrations, then stopped before assertions because the current application module does not provide the legacy `PrismaService` expected by that test.
- The disposable MySQL portal runner also started MySQL and applied migrations, then stopped before assertions because its Nest test module lacks `MongoSubscriptionPaymentService`.
- These integration-test wiring issues are separate from the dependency change and still need remediation before claiming full integration coverage.

## Historical note

The findings documented on 2026-11-03 were superseded by the current scan and are not current package counts.
