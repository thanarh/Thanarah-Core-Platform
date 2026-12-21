---
name: Role-aware Thanarah UI
description: Project scope for role-related navigation and presentation changes.
---

Treat role changes to the interface as permission-aware navigation and presentation. Do not change backend role grants or authorization rules unless the user explicitly approves a concrete role-to-permission mapping.

**Why:** Navigation cleanup should not accidentally broaden or revoke access to clinical or administrative data.

**How to apply:** Use server-resolved tenant permission codes to show or hide workspace links. Keep server-side authorization unchanged and verify both UI and API access when changing permissions.

When changing built-in role profiles, retain their existing role codes and update their names and grants instead of recoding them.

**Why:** Existing membership and staff assignments refer to persisted role records; changing codes can leave old access in place or orphan assignments.

**How to apply:** Preserve `OWNER`, `ADMIN`, and `MEMBER` identifiers during permission migrations, and audit per-tenant changes before applying them.

For Smart Clinic, the user approved this role mapping on 2026-11-21:
- `OWNER`: full tenant access.
- `ADMIN`: operational settings, without clinical documentation or finance approvals.
- `DOCTOR`: create and sign prescriptions, create lab/imaging orders, and read results.
- `NURSE`: read and document within nursing scope, without prescribing.
- `RECEPTIONIST`: patients and appointments only.
- `FINANCE_PREPARER`: prepare and submit insurance requests.
- `FINANCE_APPROVER`: review insurance decisions.
- `PHARMACIST`, `LAB_TECH`, and `IMAGING_TECH`: separate restricted workflow roles.

**Why:** The user explicitly approved this concrete role-to-permission mapping.

**How to apply:** Keep the clinical, pharmacy, and finance duties separate; do not assign a role to an account without confirming its intended clinic identity.

The development platform administrator may become the first clinic owner only through the guarded bootstrap when the tenant has no memberships. Preserve the ordinary prohibition on self-inviting or self-assigning roles.

**Why:** The user explicitly approved the platform administrator as owner of the empty development clinic, without approving broader self-assignment.

**How to apply:** Keep the one-time empty-tenant condition, development database guard, and audit record together; do not turn this into a general tenant role-management bypass.

## منصة العيادات والاشتراكات

طلب المستخدم أن يرى مسؤول المنصة دليل العيادات والاشتراكات الفعالة وصلاحيات حسابه الممنوحة بوضوح. بيانات طلبات العملاء والمستندات تبقى نطاقًا منفصلًا حتى يحدد المستخدم ما الذي يجب عرضه.

**Why:** غياب هذه الروابط جعل دخول مسؤول المنصة لا يقوده إلى واجهته ومعلوماته الإدارية بوضوح.

**How to apply:** اربط دليل العيادات بـ `platform.read` والاشتراكات الفعلية بـ `subscriptions.read`، واعرض الصلاحيات التي يثبتها الخادم فقط. لا تمنح جميع صلاحيات المنصة أو تفتح بيانات الطلبات والمستندات تلقائيًا.

## وصول مسؤول المنصة إلى السجلات الطبية

في 2026-12-21 وافق المالك على وصول مسؤول المنصة الأعلى عبر العيادات لقراءة السجلات الطبية وتعديلها وحذفها. يقتصر ذلك على حساب المسؤول الأعلى المحدد، ويُنفذ الحذف كأرشفة منطقية قابلة للاستعادة مع سجل تدقيق، لا كمحو مادي دائم.

**Why:** أكد المالك صراحةً أن صلاحية مسؤول المنصة تشمل الملفات الطبية، ثم اختار القراءة والتعديل والحذف.

**How to apply:** لا تمنح الوصول العابر للعيادات إلا لدور `SUPER_ADMIN` الذي يحسمه الخادم؛ أنشئ سياق دعم مميزًا بعد التحقق من أن العيادة نشطة، ولا تنشئ عضوية وهمية أو تقبل الدور من العميل. دقّق كل قراءة وكتابة وتصدير وطباعة مع هوية المنفذ والعيادة والسجل والإجراء، واشترط سببًا للكتابة. ارفض HTTP DELETE واستخدم الأرشفة القابلة للاستعادة. لا توسّع ذلك إلى أدوار أخرى.
