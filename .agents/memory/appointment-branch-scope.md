---
name: Appointment branch scope
description: Include the selected branch in appointment searches for branch-scoped staff.
---

Appointment lookup from the encounter workspace must pass the selected `branchId` when filtering eligible appointments. A facility-only query is not equivalent for branch-scoped staff and can be denied even when the user can read appointments in their assigned branch.

**Why:** The browser flow exposed that the appointment selector queried a whole facility while its users could be authorized only for one branch.

**How to apply:** Keep appointment branch selection wired to the API query, clear stale results when the branch changes, and verify with an authenticated branch-scoped user.

Appointment permission grants do not create a staff location scope. A receptionist membership must also have an active staff profile and facility or branch assignment before scoped appointment reads can succeed.

**Why:** The synthetic receptionist had the correct role grants but could not load the appointment workspace until the fixture linked that membership to its authorized facility.

**How to apply:** When preparing receptionist test accounts, verify both the resolved permission codes and the staff-scope assignments; do not broaden the role to compensate for missing location data.
