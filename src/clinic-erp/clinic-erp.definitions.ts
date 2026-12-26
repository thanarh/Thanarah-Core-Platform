import { z } from 'zod';

export type FieldType =
  | 'text' | 'textarea' | 'number' | 'money' | 'date' | 'select' | 'ref' | 'image' | 'lines';

export interface ErpField {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: ReadonlyArray<readonly [string, string]>;
  ref?: string;
  columns?: ErpField[];
}

export interface ErpDefinition {
  type: string;
  title: string;
  kind: 'master' | 'document';
  prefix: string;
  /** Documents only: whether posting writes a ledger entry or just approves. */
  posts?: boolean;
  fields: ErpField[];
}

const text = (key: string, label: string, required = false): ErpField => ({ key, label, type: 'text', required });
const date = (key: string, label: string, required = true): ErpField => ({ key, label, type: 'date', required });
const money = (key: string, label: string, required = true): ErpField => ({ key, label, type: 'money', required });
const num = (key: string, label: string, required = false): ErpField => ({ key, label, type: 'number', required });
const ref = (key: string, label: string, to: string, required = true): ErpField => ({ key, label, type: 'ref', ref: to, required });
const memo: ErpField = { key: 'memo', label: 'البيان', type: 'textarea' };
const name = text('name', 'الاسم', true);
const notes: ErpField = { key: 'notes', label: 'ملاحظات', type: 'textarea' };

export const ACCOUNT_TYPES = [
  ['ASSET', 'أصول'], ['LIABILITY', 'خصوم'], ['EQUITY', 'حقوق ملكية'], ['REVENUE', 'إيرادات'], ['EXPENSE', 'مصروفات'],
] as const;

const journalLines: ErpField = {
  key: 'lines', label: 'أطراف القيد', type: 'lines', required: true,
  columns: [
    ref('account', 'الحساب', 'account'),
    money('debit', 'مدين', false),
    money('credit', 'دائن', false),
    ref('costCenter', 'مركز التكلفة', 'costCenter', false),
    text('note', 'ملاحظة'),
  ],
};

const itemLines: ErpField = {
  key: 'lines', label: 'البنود', type: 'lines', required: true,
  columns: [text('description', 'الصنف / الخدمة', true), num('quantity', 'الكمية', true), money('price', 'السعر')],
};

const voucherFields = (partyLabel: string, cashLabel: string, counterLabel: string): ErpField[] => [
  date('date', 'التاريخ'),
  text('party', partyLabel, true),
  money('amount', 'المبلغ'),
  ref('cashAccount', cashLabel, 'account'),
  ref('counterAccount', counterLabel, 'account'),
  ref('paymentMethod', 'طريقة الدفع', 'paymentMethod', false),
  ref('costCenter', 'مركز التكلفة', 'costCenter', false),
  memo,
];

const purchaseFields: ErpField[] = [
  date('date', 'التاريخ'),
  ref('supplier', 'المورد', 'supplier'),
  text('supplierReference', 'رقم فاتورة المورد'),
  ref('debitAccount', 'حساب المشتريات / الأصل', 'account'),
  ref('creditAccount', 'حساب السداد (الموردون أو الصندوق)', 'account'),
  itemLines,
  num('vatPercent', 'نسبة الضريبة %'),
  ref('vatAccount', 'حساب ضريبة المدخلات', 'account', false),
  memo,
];

export const ERP_DEFINITIONS: ErpDefinition[] = [
  { type: 'account', title: 'شجرة الحسابات', kind: 'master', prefix: 'AC', fields: [
    text('code', 'رقم الحساب', true), name,
    { key: 'accountType', label: 'النوع', type: 'select', options: ACCOUNT_TYPES, required: true },
    ref('parent', 'الحساب الرئيسي', 'account', false),
  ] },
  { type: 'erpSupplier', title: 'بيانات الموردين', kind: 'master', prefix: 'SU', fields: [name, text('phone', 'الجوال'), text('vatNumber', 'الرقم الضريبي'), notes] },
  { type: 'costCenter', title: 'مراكز التكلفة', kind: 'master', prefix: 'CC', fields: [name, text('code', 'الرمز')] },
  { type: 'expenseType', title: 'مصاريف أخرى', kind: 'master', prefix: 'EX', fields: [name, ref('account', 'حساب المصروف', 'account', false), notes] },
  { type: 'provider', title: 'مزودي الخدمة', kind: 'master', prefix: 'SP', fields: [name, text('specialty', 'التخصص'), text('phone', 'الجوال'), notes] },
  { type: 'paymentMethod', title: 'طرق الدفع', kind: 'master', prefix: 'PM', fields: [name, ref('account', 'الحساب المرتبط', 'account', false)] },
  { type: 'salesRep', title: 'مندوبي المبيعات', kind: 'master', prefix: 'SR', fields: [name, text('phone', 'الجوال'), num('commissionPercent', 'نسبة العمولة %')] },
  { type: 'itemGroup', title: 'مجموعات الأصناف', kind: 'master', prefix: 'IG', fields: [name, notes] },
  { type: 'item', title: 'كارت صنف عام', kind: 'master', prefix: 'IT', fields: [name, ref('group', 'المجموعة', 'itemGroup', false), text('unit', 'الوحدة'), money('purchasePrice', 'سعر الشراء', false), notes] },
  { type: 'assetGroup', title: 'مجموعات الأصول', kind: 'master', prefix: 'AG', fields: [name, num('lifeMonths', 'العمر الإنتاجي (شهر)', true)] },
  { type: 'asset', title: 'سجل الأصول', kind: 'master', prefix: 'FA', fields: [
    name, ref('group', 'مجموعة الأصل', 'assetGroup'), date('purchaseDate', 'تاريخ الشراء'), money('cost', 'التكلفة'), money('salvage', 'قيمة الخردة', false), text('location', 'المكان'), notes,
  ] },
  { type: 'serviceDiscount', title: 'خصم الخدمات (قائمة مرجعية)', kind: 'master', prefix: 'DS', fields: [name, num('percent', 'نسبة الخصم %', true), date('from', 'من', false), date('to', 'إلى', false), notes] },
  { type: 'contract', title: 'إدارة العقود', kind: 'master', prefix: 'CT', fields: [name, num('discountPercent', 'نسبة خصم العقد %'), date('startDate', 'بداية العقد'), date('endDate', 'نهاية العقد'), text('contactPhone', 'جوال المسؤول'), notes] },
  { type: 'priceItem', title: 'قائمة الأسعار', kind: 'master', prefix: 'PL', fields: [name, money('price', 'السعر'), text('clinic', 'العيادة')] },
  { type: 'printSettings', title: 'إعدادات طباعة الفاتورة', kind: 'master', prefix: 'PS', fields: [text('name', 'اسم المنشأة', true), text('taxNumber', 'الرقم الضريبي'), text('phone', 'الجوال'), text('logoUrl', 'مسار الشعار'), { key: 'header', label: 'عبارة أعلى الفاتورة', type: 'textarea' }, { key: 'footer', label: 'سياسة الاسترجاع', type: 'textarea' }] },
  { type: 'patientProfile', title: 'بيانات المريض الإضافية', kind: 'master', prefix: 'PP', fields: [
    text('patientId', 'المريض', true), text('paymentType', 'نوع التعامل'), text('docType', 'نوع الوثيقة'), text('nationality', 'الجنسية'), ref('salesRep', 'مندوب المبيعات', 'salesRep', false),
    text('referral', 'كيف تعرف علينا'), text('maritalStatus', 'الحالة الاجتماعية'), text('profession', 'المهنة'), text('religion', 'الديانة'), text('company', 'العميل / الشركة'),
    text('insuranceClass', 'الكلاس'), num('copayPercent', 'نسبة التحمل'), money('patientShare', 'تحمل المريض', false), money('maxCoverage', 'أقصى حد تغطية فى الزيارة', false),
    text('insuranceCard', 'رقم بطاقة التأمين'), text('contractNumber', 'رقم العقد'), date('expiry', 'تاريخ الصلاحية', false), notes,
  ] },
  { type: 'visit', title: 'الزيارات', kind: 'master', prefix: 'V', fields: [
    text('patientId', 'المريض', true), text('patientName', 'اسم المريض', true), text('fileNumber', 'رقم الملف', true), date('date', 'التاريخ'),
    { key: 'clinic', label: 'العيادة', type: 'select', required: true, options: [['DERMA', 'عيادة الجلدية'], ['DENTAL', 'عيادة الأسنان'], ['GENERAL', 'عيادة عامة']] },
    text('doctor', 'الطبيب', true),
    { key: 'state', label: 'حالة الزيارة', type: 'select', required: true, options: [['WAITING', 'الانتظار'], ['DONE', 'تمت'], ['ARCHIVED', 'الأرشيف']] },
    { ...itemLines, required: false }, text('paymentMethod', 'طريقة الدفع'), text('invoiceId', 'الفاتورة'), notes,
  ] },
  { type: 'consent', title: 'إدارة الصور والإقرارات', kind: 'master', prefix: 'CN', fields: [
    text('patientName', 'اسم المريض', true), text('patientFile', 'رقم الملف'), text('procedure', 'الإجراء', true), date('signedDate', 'تاريخ الإقرار'),
    { key: 'image', label: 'صورة الإقرار أو الحالة', type: 'image' }, notes,
  ] },

  { type: 'journal', title: 'قيد محاسبي', kind: 'document', prefix: 'JV', posts: true, fields: [date('date', 'التاريخ'), memo, journalLines] },
  { type: 'opening', title: 'الأرصدة الافتتاحية', kind: 'document', prefix: 'OB', posts: true, fields: [date('date', 'التاريخ'), memo, journalLines] },
  { type: 'paymentVoucher', title: 'سندات الصرف', kind: 'document', prefix: 'PV', posts: true, fields: voucherFields('المستلم', 'يصرف من (صندوق / بنك)', 'الحساب المقابل') },
  { type: 'receiptVoucher', title: 'سندات القبض', kind: 'document', prefix: 'RV', posts: true, fields: voucherFields('استلمنا من', 'يودع في (صندوق / بنك)', 'الحساب المقابل') },
  { type: 'cashTransfer', title: 'تحويل النقدية', kind: 'document', prefix: 'TR', posts: true, fields: [date('date', 'التاريخ'), ref('fromAccount', 'من حساب', 'account'), ref('toAccount', 'إلى حساب', 'account'), money('amount', 'المبلغ'), memo] },
  { type: 'purchaseRequest', title: 'طلب شراء', kind: 'document', prefix: 'PR', posts: false, fields: [date('date', 'التاريخ'), ref('supplier', 'المورد المقترح', 'supplier', false), itemLines, memo] },
  { type: 'purchaseInvoice', title: 'فاتورة شراء عامة', kind: 'document', prefix: 'PI', posts: true, fields: purchaseFields },
  { type: 'purchaseReturn', title: 'مرتجع شراء عام', kind: 'document', prefix: 'PT', posts: true, fields: purchaseFields },
  { type: 'quote', title: 'عروض الأسعار', kind: 'document', prefix: 'QT', posts: false, fields: [date('date', 'التاريخ'), text('patientName', 'اسم العميل', true), text('phone', 'الجوال'), date('validUntil', 'صالح حتى', false), itemLines, memo] },
  { type: 'invoiceReturn', title: 'سجل مرتجع الفواتير', kind: 'document', prefix: 'IR', posts: true, fields: [date('date', 'التاريخ'), text('invoiceNumber', 'رقم الفاتورة', true), money('amount', 'مبلغ المرتجع'), ref('revenueAccount', 'حساب الإيراد', 'account'), ref('cashAccount', 'رد المبلغ من', 'account'), memo] },
];

export const definitionFor = (type: string): ErpDefinition | undefined =>
  ERP_DEFINITIONS.find((definition) => definition.type === type);

const MAX_AMOUNT = 1_000_000_000;

function fieldSchema(field: ErpField): z.ZodTypeAny {
  let schema: z.ZodTypeAny;
  switch (field.type) {
    case 'money':
      schema = z.number().min(0).max(MAX_AMOUNT).refine(
        (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'أدخل المبلغ بدقة هللتين');
      break;
    case 'number':
      schema = z.number().min(0).max(1_000_000);
      break;
    case 'date':
      schema = z.string().regex(/^(19|20)\d{2}-\d{2}-\d{2}$/u).refine((value) => {
        const parsed = new Date(`${value}T00:00:00Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
      }, 'تاريخ غير صحيح');
      break;
    case 'select':
      schema = z.string().refine((value) => (field.options ?? []).some(([code]) => code === value));
      break;
    case 'ref':
      schema = z.string().min(1).max(64);
      break;
    case 'image':
      schema = z.string().max(900_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/u, 'صورة غير مدعومة');
      break;
    case 'lines':
      schema = z.array(objectSchema(field.columns ?? [])).min(1).max(100);
      break;
    case 'textarea':
      schema = z.string().trim().max(1000);
      break;
    default:
      schema = z.string().trim().max(160);
  }
  if (!field.required) return schema.optional();
  return field.type === 'text' || field.type === 'textarea' ? z.string().trim().min(1).max(160) : schema;
}

export function objectSchema(fields: ErpField[]) {
  return z.object(Object.fromEntries(fields.map((field) => [field.key, fieldSchema(field)]))).strict();
}

export const DEFAULT_ACCOUNTS: ReadonlyArray<readonly [string, string, string]> = [
  ['1100', 'الصندوق', 'ASSET'], ['1110', 'البنك', 'ASSET'], ['1200', 'العملاء', 'ASSET'], ['1300', 'ضريبة المدخلات', 'ASSET'],
  ['1500', 'الأصول الثابتة', 'ASSET'], ['1590', 'مجمع الإهلاك', 'ASSET'], ['2100', 'الموردون', 'LIABILITY'], ['2200', 'ضريبة المخرجات', 'LIABILITY'],
  ['3100', 'رأس المال', 'EQUITY'], ['3200', 'الأرباح المبقاة', 'EQUITY'], ['4100', 'إيرادات العيادة', 'REVENUE'],
  ['5100', 'المصروفات العمومية', 'EXPENSE'], ['5200', 'مصروف الإهلاك', 'EXPENSE'], ['5900', 'خسائر استبعاد الأصول', 'EXPENSE'],
];
