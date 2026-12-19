---
name: Clinic inventory and procurement role separation
description: User-approved role boundaries for clinic inventory, suppliers, and purchase orders
---

Keep the approved separation of duties for clinic inventory and procurement roles:
- `OWNER`: full access to inventory, suppliers, and purchase-order lifecycle.
- `ADMIN`: manages suppliers and purchase orders (create, submit, cancel, mark approved orders ready for manual purchase) and reads catalog names/units, but cannot review/approve purchase orders or mutate stock.
- `PHARMACIST`: manages inventory catalog, batches, audited movements, transfers, and purchase-order receipt, but cannot create/review purchase orders or manage suppliers.
- `FINANCE_PREPARER` and `FINANCE_APPROVER`: read-only access to purchase orders and costs.
- `DOCTOR`: availability-only view without batch details or unit costs.

Purchase orders stop at `READY_TO_PURCHASE` for manual external purchasing; the app does not place supplier orders or process supplier payments.

**Why:** The user explicitly confirmed this default role distribution during clinic inventory and procurement implementation to preserve separation of duties and prevent clinical/cost data leakage.

**How to apply:** Preserve these permission boundaries when updating default tenant roles, controllers, or workspace UI visibility; do not collapse procurement approval into `ADMIN` or expose batch/cost fields to `DOCTOR` without explicit user approval.
