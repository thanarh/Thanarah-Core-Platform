# Customer journey UI contract

Arabic RTL Thanarah customer acquisition and delivery, separate from clinical
appointments and internal company operations. This extends the existing Nest
app and platform identities. No new auth provider, payment provider, invented
prices or successful WhatsApp verification.

## Frontend integration

Static pages `/welcome/` (public services and packages), `/customer/` (customer
account and application portal), `/customer-admin/` (authorized employees).
Keep existing `/` and clinical pages intact. Use `/assets/logo-mark.svg`.
Load `/company/api.js` then `/journey/api.js`; main agent supplies the latter.
The global `JourneyApi` below returns JSON objects directly, and throws errors
with `status`, `code`, `message`. Authentication tokens remain memory-only,
refresh uses the existing secure cookie. Never store passwords or tokens.

Except for short-lived email challenges, all mutation inputs include `operationId: crypto.randomUUID()`; keep the SAME
operationId AND submitted input across uncertain network/server errors, show it
to the user, and disable duplicate clicks. Keep forms on errors. Definite
4xx rejection permits a fresh operation. All edits/actions include `version`
(optimistic concurrency).

## JSON shapes

Mongo `_id` strings identify records; timestamps serialize as ISO strings.

`CatalogData`: `{registrationOpen:boolean, termsText:string,
services:[{key,title,description,published:boolean}],
packages:[{code:"Lite"|"Pro"|"Infinity",description,features:string[],
planId:uuid|null,priceMinor:decimalIntegerString|null,published:boolean}],
documents:[{key,label,required:boolean}],
seller:{name,address,taxNumber,prefix}|null}`.
The current editor writes exactly these three package codes. Historical orders
may still contain `Customize`; do not use it for new package selections. There
must be no duplicate service, document, or package keys.
Money is SAR integer halalas, never float arithmetic. An absent price is
"السعر بعد مراجعة الطلب", not zero/free. Empty package features mean not yet
published, not promises of features. No fake testimonials or metrics.

`Catalog`: `{_id:"catalog",version,draft:CatalogData,live:CatalogData|null,
liveVersion:number,updatedBy,updatedAt,publishedBy,publishedAt}`.
Edits do not change published content. Independent publication required.

`PublicCatalog`: `{version,demo,registrationOpen,ordersOpen,termsText,services,
packages,documents,whatsapp:{available:false,status:"NOT_CONFIGURED"}}`.
When no live catalog exists, `demo:true` exposes only the fixed, clearly labeled
demo services and owner-approved package prices. It never exposes a saved
unpublished draft; orders remain closed and terms/documents stay empty. Once an
independent reviewer publishes a live catalog, `demo:false` returns only that
catalog's published services and packages. Default registration allows an
account, but submitting an application requires published terms and open orders.
The admin draft includes an explicitly marked sample terms string; publication
is rejected while demo markers or bracketed unresolved placeholders remain in
terms, service/package descriptions, or package features. Both catalog editors
offer a bilingual-independent Arabic terms outline with unresolved fields for
legal and commercial review. Inserting it changes only the editor field;
operators must explicitly save the draft. It remains unpublished and cannot be
published until the placeholders and draft markers are removed and an independent
reviewer publishes it.

`Profile`: `{legalName,displayName,registrationNumber,city,address,
contactName,phoneE164}`. All required, strings, phone e.g. `+966500000001`.
`Account`: `{_id:uuid,userId:uuid,email,verifiedEmail?:string,fullName,profile:Profile|null,
version,phoneVerification:{status:"UNVERIFIED"|"VERIFIED",
phoneE164:string|null,verifiedAt:ISO|null},createdAt,updatedAt}`.
Profile changes never alter platform roles, and changed phone resets verification.

`Order`: `{_id,customerId,version,purpose:"NEW"|"RENEWAL",packageCode,
packageSnapshot:Package,requirements:[{key,label,required}],
termsVersion,profile:Profile,status,open,managerId:uuid|null,
clientId:uuid|null,tenantId:uuid|null,subscriptionId:uuid|null,
parentOrderId:uuid|null,reason:string|null,createdAt,updatedAt,
approvedBy:uuid|null,activatedBy:uuid|null,deliveredAt:ISO|null}`.
Statuses: DRAFT, SUBMITTED, CHANGES_REQUESTED, REJECTED, APPROVED, ACTIVE,
DELIVERED, CANCELLED. One open order per customer. Assignments link to the
existing internal employees and CRM clients. Customer sees only their records.
Documents upload only in DRAFT or CHANGES_REQUESTED. ACTIVE means staff checked
an existing prepared tenant/subscription/owner; DELIVERED requires the customer
to acknowledge receipt. No password is sent. A renewal is a NEW review cycle,
not an automatic extension of paid dates.

`Document`: `{_id,orderId,key,fileName,mimeType,sha256,size,status:
"PENDING"|"APPROVED"|"REJECTED",reason,version,superseded,uploadedAt,reviewedAt}`.
Download only via protected API, attachment, not public static URLs.
PDF, PNG, JPEG only, 4MiB max/file. Multipart field `receipt` deliberately
reuses the existing validated file parser, extra fields `key`, `version`,
`operationId`. Never embed document bytes in JSON.

`Invoice`: `{_id,orderId,customerId,tenantId,subscriptionId,version,
status:"DRAFT"|"ISSUED"|"PAID"|"VOID",number:string|null,
subtotalMinor,taxMinor,totalMinor,currency:"SAR",description,dueDate,
seller:null|Seller,createdBy,issuedBy,transferId:null|uuid,
issuedAt:null|ISO,createdAt,updatedAt}`.
No inferred tax rate. Drafts explicitly labeled non-issued, non-tax-compliance
claim. Issue requires an independently approved published seller policy,
independent finance reviewer, and an active linked subscription. Payment only
links a real approved matching transfer through existing subscription payment
review; no arbitrary "mark paid" button.

`Event`: `{_id,orderId,action,actorUserId,at,reason,fromVersion,toVersion}`.
`Review`: `{_id,orderId,customerId,rating:1..5,comment,createdAt}` private
feedback, one per delivered order, never published as testimonials automatically.

## Exact available methods

Public/auth:
- `catalog()` -> PublicCatalog.
- `register({operationId,fullName,email,password})` -> `{registered:true}`.
  Creates a platform login identity with NO company/tenant roles, plus customer
  account. It does not auto-login. Then call `login(email,password)`.
- `login(email,password)` -> boolean; `restoreSession()` -> boolean;
  `logout()` -> void.

Customer:
- `me()` -> `{account,orders:Order[],whatsapp:{available:false,status:"NOT_CONFIGURED"}}`.
- `profile({operationId,version,profile})` -> Account.
- `createOrder({operationId,packageCode,parentOrderId?:uuid})` -> Order.
- `order(id)` -> `{order,documents:Document[],events:Event[],invoices:Invoice[],
review:Review|null,delivery:{available:boolean,url:string|null}}`.
- `customerAction(id,{operationId,version,action:"submit"|"cancel"|"acknowledge"|"accept_final_terms",
reason?:string,acceptedTermsVersion?:number,acceptedFinalTermsVersion?:number})` -> Order. Submit requires the
explicitly accepted `order.termsVersion`; display its immutable `order.termsText`.
- `sendEmailCode()` and `verifyEmail(code)` use authenticated POST `/customer/email/send` and `/customer/email/verify` (`{code}`), returning `{verified:boolean}`. SMTP is required. The 16-character hex code expires after ten minutes or five attempts. Reload `me()` on verification.
- `upload(id,formData)` -> Document. Uploads and submission require a verified account email. Account limit: 20 MiB and 40 files. Replacing a file removes the old copy; cancellation removes order files.
- Submission validates and snapshots the active plan only. Staff activation provisions missing clinic, membership, subscription and storage links, never customer submission.
- `downloadDocument(id)` -> authenticated browser download.
- `sendWhatsApp({operationId})` -> sends a short-lived OTP through the central
  Thanarah platform WhatsApp Baileys connection after explicit customer consent.
  Returns `{challengeId,status:"QUEUED",requestId,expiresAt}`; `requestId` is
  the challenge reference, not delivery confirmation. Fails closed if the
  channel is disconnected, the OTP signing secret is invalid, or challenge
  expiry storage is not ready. An uncertain send result is not retried
  automatically, to avoid sending duplicate codes.
- `review(id,{operationId,rating,comment})` -> Review.
- `subscription(id)` -> existing tenant subscription portal JSON (only for
  own ACTIVE/DELIVERED linked order): `{subscription,transfers,paymentInstructions,...}`.
  Treat returned structure defensively and display actual data; do not invent.
- `uploadTransfer(id,formData,operationId)` -> existing transfer submission,
  FormData field `receipt` ONLY; no extra fields. Existing bank instructions
  may be disabled, display that explicitly.

Admin:
- `adminSession()` -> `{userId,isRoot,permissions:string[],employeeId?,
employees:[{_id,data:{name,roleIds,status,...}}],
plans:[{_id,key,name,status}],tenants:[{_id,legalName,displayName,status}],
subscriptions:[{_id,tenantId,planId,status,startsAt,endsAt}]}`.
  Permissions: customers.read (assigned scope), customers.manage,
  customers.manage_all (all accounts/unassigned), customers.review,
  customers.activate, customers.catalog, finance.read/manage/post.
- `adminCatalog()` -> Catalog; `saveCatalog({operationId,version,data:CatalogData})`
  -> Catalog; `publishCatalog({operationId,version,reason})` -> Catalog.
  Independent publisher required, not last editor. Draft configuration must
  have explicit terms before publication; seller may remain null (billing off).
- `adminOrders({page?:number,status?:string})` -> `{items:Order[],total,page,limit:30}`.
- `adminOrder(id)` -> same detail as customer + `account` and, for preliminary
  orders, `catalogReadiness.status` (`CATALOG_NOT_PUBLISHED`,
  `PACKAGE_NOT_PUBLISHED`, `PLAN_NOT_LINKED`, `PLAN_NOT_ACTIVE`, or `READY`).
  It is informational; catalog publication does not block activation.
- `adminAction(id,{operationId,version,action:"assign"|"request_changes"|
"reject"|"approve"|"send_final_terms"|"activate",reason?,finalTermsText?:string,
managerId?:uuid,tenantId?:uuid,subscriptionId?:uuid})` -> Order.
  Sending final terms requires an independently published catalog, the selected
  package to be published and linked to an active platform plan, and an assigned
  account manager. This action is optional and is not required for activation.
  Activation is allowed directly from a submitted request once an active account
  manager is assigned. Customer final-term acceptance and document review are
  optional; WhatsApp verification is not a precondition for staff activation.
  Activate still validates a prepared clinic/subscription through existing
  platform setup (links `/platform-setup/`, `/team-setup/`, `/platform-saas/`),
  exact active OWNER membership for this customer, the live subscription plan,
  and active primary storage. If the package already has a plan link, it must
  match the selected subscription; if it has none, activation records the
  selected subscription's plan in the order snapshot. Transfer receipt review
  remains separate; activating an order never records payment as settled.
- `reviewDocument(id,{operationId,version,decision:"APPROVED"|"REJECTED",reason})`
  -> Document.
- `adminDownloadDocument(id)` -> authenticated browser download.
- `createInvoice(orderId,{operationId,subtotalMinor,taxMinor,description,dueDate})`
  -> Invoice; invoice has one non-void record per order.
- `invoiceAction(id,{operationId,version,action:"issue"|"void"|"link_payment",
reason,transferId?:uuid})` -> Invoice.
- `adminEvents({page?:number})` -> `{items:Event[],total,page,limit:50}`.

## UI requirements

Expose all the above functional surfaces, not JSON-only API placeholders.
Staff catalog editor can use structured forms for services/packages/requirements
and seller; include draft/publication status, no plain JSON editor as main UI.
Customer must accept the displayed published terms explicitly before submit.
State transitions and blocked reasons must be comprehensible in Arabic.
Do not let admin view a customer password or set verification success.
Show purpose/renewal, document rejection reasons, assigned account-manager name
when available, chronological events, and the real receipt acknowledgment.
Return only a generic registration conflict; do not enumerate existing users.
Keep all old app routes and permissions unchanged.
