---
name: Platform support tenant context
description: SUPER_ADMIN support access has no clinic membership, so membership-bound writes fail.
---
The SUPER_ADMIN support context carries no membership. Membership-role assignment,
staff-role and facility/branch scope writes require an actor membership and return
"not found" or "invalid context" for it.

**Why:** the owner manages clinics with a platform account, so a feature can pass as
clinic owner and still fail for the owner.

**How to apply:** test clinic-management writes with both contexts.
