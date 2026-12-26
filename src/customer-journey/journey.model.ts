import { z } from 'zod';
import { Binary } from 'mongodb';
import { BILLING_TERMS } from '../subscriptions/billing-term';
export const id = z.string().uuid();
export const short = z.string().trim().min(1).max(191);
export const reason = z.string().trim().min(3).max(500);
export const minor = z.string().regex(/^(0|[1-9]\d{0,11})$/u);
export const command = { operationId: id };
export const version = z.number().int().nonnegative();
export const packageCode = z.enum([
  // The one package on sale. The other codes keep saved orders readable.
  'Main',
  'BookingOnline',
  'ClinicManagement',
  'SmartAgent',
  'IntegratedSystem',
  'CompleteSystem',
  'Lite',
  'Pro',
  'Infinity',
  // Retained so older saved orders remain readable; new catalog UI uses Infinity.
  'Customize',
]);
export const billingTerm = z.enum(BILLING_TERMS);
const key = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/u);
export const requirement = z.object({ key, label: short, required: z.boolean() }).strict();
export const packageSchema = z
  .object({
    code: packageCode,
    nameAr: z.string().trim().max(120).optional(),
    nameEn: z.string().trim().max(120).optional(),
    description: z.string().trim().max(1000),
    features: z.array(short).max(30),
    planId: id.nullable(),
    priceMinor: minor.nullable(),
    annualPriceMinor: minor.nullable().optional(),
    semiAnnualPriceMinor: minor.nullable().optional(),
    lifetimePriceMinor: minor.nullable().optional(),
    published: z.boolean(),
  })
  .strict();
export const sellerSchema = z
  .object({
    name: short,
    address: z.string().trim().min(5).max(500),
    taxNumber: z.string().trim().min(1).max(40),
    prefix: z.string().regex(/^[A-Z][A-Z0-9-]{0,11}$/u),
  })
  .strict();
export const catalogDataSchema = z
  .object({
    registrationOpen: z.boolean(),
    ordersOpen: z.boolean().optional(),
    termsText: z.string().trim().max(10000),
    services: z
      .array(
        z
          .object({
            key,
            title: short,
            description: z.string().trim().min(1).max(3000),
            published: z.boolean(),
          })
          .strict(),
      )
      .max(30),
    packages: z.array(packageSchema).min(1).max(8),
    documents: z.array(requirement).max(10),
    seller: sellerSchema.nullable(),
  })
  .strict()
  .superRefine((data, ctx) => {
    for (const list of [
      data.services.map((x) => x.key),
      data.documents.map((x) => x.key),
      data.packages.map((x) => x.code),
    ])
      if (new Set(list).size !== list.length)
        ctx.addIssue({ code: 'custom', message: 'Duplicate catalog key' });
  })
  .transform((data) => ({
    ...data,
    ordersOpen: data.ordersOpen ?? data.registrationOpen,
  }));
export const catalogSchema = z
  .object({
    _id: z.literal('catalog'),
    version,
    draft: catalogDataSchema,
    live: catalogDataSchema.nullable(),
    liveVersion: version,
    updatedBy: id.nullable(),
    updatedAt: z.date().nullable(),
    publishedBy: id.nullable(),
    publishedAt: z.date().nullable(),
  })
  .strict();
export const profileSchema = z
  .object({
    legalName: short,
    displayName: short,
    registrationNumber: short,
    taxNumber: z.string().trim().max(40).optional(),
    city: short,
    address: z.string().trim().min(5).max(500),
    contactName: short,
    phoneE164: z.string().regex(/^\+[1-9]\d{7,14}$/u),
  })
  .strict();
export const profileInputSchema = profileSchema
  .extend({ taxNumber: z.string().trim().min(1).max(40) })
  .strict();
export const accountSchema = z
  .object({
    _id: id,
    userId: id,
    email: z.string().email().max(254),
    verifiedEmail: z.string().email().max(254).optional(),
    fullName: short,
    profile: profileSchema.nullable(),
    version: version.min(1),
    phoneVerification: z
      .object({
        status: z.enum(['UNVERIFIED', 'VERIFIED']),
        phoneE164: z.string().nullable(),
        verifiedAt: z.date().nullable(),
      })
      .strict(),
    createdAt: z.date(),
    updatedAt: z.date(),
  })
  .strict();
export const orderStatus = z.enum([
  'DRAFT',
  'SUBMITTED',
  'CHANGES_REQUESTED',
  'REJECTED',
  'APPROVED',
  'ACTIVE',
  'DELIVERED',
  'CANCELLED',
]);
export const finalTermsSchema = z
  .object({
    version: version.min(1),
    text: z.string().trim().min(20).max(10000),
    sentAt: z.date(),
    sentBy: id,
    acceptedAt: z.date().nullable(),
    acceptedBy: id.nullable(),
    acceptedVersion: version.min(1).nullable(),
  })
  .strict();
export const orderSchema = z
  .object({
    _id: id,
    customerId: id,
    version: version.min(1),
    preliminary: z.boolean().default(false),
    purpose: z.enum(['NEW', 'RENEWAL']),
    packageCode,
    packageSnapshot: packageSchema,
    // Absent on orders placed before terms existed; those stay open-ended monthly.
    term: billingTerm.optional(),
    requirements: z.array(requirement),
    termsVersion: version.min(1),
    termsText: z.string().min(20).max(10000),
    finalTerms: finalTermsSchema.nullable().default(null),
    profile: profileSchema,
    status: orderStatus,
    open: z.boolean(),
    managerId: id.nullable(),
    clientId: id.nullable(),
    tenantId: id.nullable(),
    subscriptionId: id.nullable(),
    parentOrderId: id.nullable(),
    reason: z.string().max(500).nullable(),
    createdAt: z.date(),
    updatedAt: z.date(),
    approvedBy: id.nullable(),
    activatedBy: id.nullable(),
    deliveredAt: z.date().nullable(),
  })
  .strict();
export const documentSchema = z
  .object({
    _id: id,
    orderId: id,
    customerId: id,
    key,
    fileName: short,
    mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg']),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
    size: z
      .number()
      .int()
      .positive()
      .max(4 * 1024 * 1024),
    bytes: z.custom<Binary>((x) => x instanceof Binary),
    status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
    reason: z.string().nullable(),
    version: version.min(1),
    superseded: z.boolean(),
    uploadedAt: z.date(),
    reviewedAt: z.date().nullable(),
    reviewedBy: id.nullable(),
  })
  .strict();
export const invoiceSchema = z
  .object({
    _id: id,
    orderId: id,
    customerId: id,
    tenantId: id.nullable(),
    subscriptionId: id.nullable(),
    version: version.min(1),
    status: z.enum(['DRAFT', 'ISSUED', 'PAID', 'VOID']),
    number: z.string().nullable(),
    subtotalMinor: minor,
    taxMinor: minor,
    totalMinor: minor,
    currency: z.literal('SAR'),
    description: z.string().trim().min(3).max(500),
    dueDate: z.iso.date(),
    seller: sellerSchema.nullable(),
    createdBy: id,
    issuedBy: id.nullable(),
    transferId: id.nullable(),
    issuedAt: z.date().nullable(),
    createdAt: z.date(),
    updatedAt: z.date(),
  })
  .strict();
export const reviewSchema = z
  .object({
    _id: id,
    orderId: id,
    customerId: id,
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(2000),
    createdAt: z.date(),
  })
  .strict();
export const registerSchema = z
  .object({
    ...command,
    fullName: short,
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(12).max(128).optional(),
  })
  .strict();
export const createOrderSchema = z
  .object({
    ...command,
    packageCode,
    term: billingTerm.optional(),
    parentOrderId: id.optional(),
  })
  .strict();
export const customerActionSchema = z
  .object({
    ...command,
    version,
    action: z.enum(['submit', 'cancel', 'acknowledge', 'accept_final_terms']),
    reason: reason.optional(),
    acceptedTermsVersion: version.optional(),
    acceptedFinalTermsVersion: version.optional(),
  })
  .strict();
export const adminActionSchema = z
  .object({
    ...command,
    version,
    action: z.enum([
      'claim',
      'assign',
      'request_changes',
      'reject',
      'approve',
      'activate',
      'send_final_terms',
    ]),
    reason: reason.optional(),
    managerId: id.optional(),
    finalTermsText: z.string().trim().min(20).max(10000).optional(),
  })
  .strict();
export type Account = z.infer<typeof accountSchema>;
export type Order = z.infer<typeof orderSchema>;
export function finalTermsAccepted(order: Pick<Order, 'preliminary' | 'finalTerms'>): boolean {
  if (!order.preliminary) return true;
  const terms = order.finalTerms;
  return Boolean(terms?.acceptedAt && terms.acceptedBy && terms.acceptedVersion === terms.version);
}
export type Catalog = z.infer<typeof catalogSchema>;
export type CatalogData = z.infer<typeof catalogDataSchema>;
export type CustomerDocument = z.infer<typeof documentSchema>;
export type Invoice = z.infer<typeof invoiceSchema>;
const catalogDraftCopyPattern =
  /مسودة|تجريبي|قبل النشر|راجع التفاصيل|غير معتمد|(?:مطلوب|بحاجة|يحتاج|تحتاج).{0,20}مراجع|\b(?:draft|demo|placeholder|unpublished|needs review|review required)\b|review before (?:publishing|publication)/iu;

export function hasCatalogDraftCopy(text: string): boolean {
  return catalogDraftCopyPattern.test(text) || /\[[^\]\r\n]{2,}\]/u.test(text);
}

export function isPublicCatalogService(service: CatalogData['services'][number]): boolean {
  return (
    service.published &&
    service.title.trim().length > 0 &&
    service.description.trim().length > 0 &&
    !hasCatalogDraftCopy(service.title) &&
    !hasCatalogDraftCopy(service.description)
  );
}

export const WHATSAPP = { available: false, status: 'NOT_CONFIGURED' } as const;
export const PRELIMINARY_ORDER_TERMS =
  'هذا طلب أولي لتأسيس العيادة. عند الإرسال ينشئ النظام سجلات تجهيز غير مفعّلة للعيادة والاشتراك؛ لا يفتح ذلك وصول العميل ولا يصدر فاتورة أو يسجل دفعة. بعد تعيين مسؤول الحساب وتفعيل الطلب يمكن فتح الوصول مباشرة دون انتظار مراجعة المستندات أو قبول شروط نهائية. لا يُسجل أي تحويل مدفوعًا قبل مراجعته ماليًا.';
export function defaultCatalog(): Catalog {
  return {
    _id: 'catalog',
    version: 0,
    liveVersion: 0,
    live: null,
    draft: {
      registrationOpen: true,
      ordersOpen: true,
      termsText: 'مسودة تجريبية للشروط؛ استبدلها بشروط معتمدة قبل نشر الكتالوج أو تفعيل أي اشتراك.',
      services: [
        {
          key: 'clinic-operations',
          title: 'إدارة العيادة',
          description:
            'مسودة تجريبية لخدمة إدارة المرضى والمواعيد والزيارات ضمن مساحة عمل العيادة. عدّل الوصف والنطاق من إدارة الكتالوج قبل النشر.',
          published: false,
        },
        {
          key: 'team-access',
          title: 'إدارة أدوار الفريق',
          description:
            'مسودة تجريبية لتنظيم أدوار الفريق وصلاحيات الوصول. راجع التفاصيل وعدّلها من إدارة الكتالوج قبل النشر.',
          published: false,
        },
      ],
      documents: [
        { key: 'commercial-register', label: 'السجل التجاري', required: true },
        { key: 'vat-certificate', label: 'وثيقة الرقم الضريبي', required: true },
        { key: 'clinic-logo', label: 'شعار العيادة', required: true },
      ],
      seller: null,
      packages: [
        {
          code: 'Main' as const,
          description: 'كل مميزات ثنارة في باقة واحدة. الأسعار قبل ضريبة القيمة المضافة.',
          features: [
            'ملفات المرضى والزيارات الطبية',
            'المواعيد والاستقبال والانتظار',
            'العلامات الحيوية والحساسية وسلامة الدواء',
            'الصيدلية ومخزون العيادة',
            'المختبر والأشعة',
            'الطوارئ والأسرّة',
            'تسجيل ومتابعة مطالبات التأمين',
            'الموردون وأوامر الشراء',
            'فواتير العيادة والمصروفات',
            'التقارير وتصدير FHIR',
            'الفروع والأطباء والخدمات',
            'أدوار الفريق وصلاحياته',
            'موقع العيادة وطلبات الحجز',
            'نطاق خاص للعيادة',
            'متجر العيادة',
            'واتساب العيادة والرد الآلي',
            'المساعد الذكي للعيادة',
            'استيراد بيانات المرضى',
          ],
          planId: null,
          priceMinor: '49900',
          semiAnnualPriceMinor: '229900',
          annualPriceMinor: '409900',
          lifetimePriceMinor: '10099900',
          published: true,
        },
      ],
    },
    updatedBy: null,
    updatedAt: null,
    publishedBy: null,
    publishedAt: null,
  };
}
