import {
  BadRequestException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { z } from 'zod';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import type { TrustedTenantContext } from './tenant-context.contract';
import { createPatientSchema, type CreatePatientInput } from './patient.dto';
import { PatientService, type PatientAuditContext } from './patient.service';

const MAX_HTML_BYTES = 1_000_000;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;
const MAX_PATIENT_ROWS = 300;
const MAX_IMPORT_TEXT_BYTES = 512_000;

export const websiteMigrationPreviewSchema = z.object({
  url: z
    .string()
    .trim()
    .min(8)
    .max(500)
    .refine((value) => /^https?:\/\//iu.test(value), 'URL must start with http:// or https://'),
  ownerConsentConfirmed: z.literal(true),
});

export type WebsiteMigrationPreviewInput = z.infer<typeof websiteMigrationPreviewSchema>;

export const patientMigrationPreviewSchema = z.object({
  format: z.enum(['csv', 'json']),
  rawText: z.string().min(1).max(MAX_IMPORT_TEXT_BYTES),
  ownerConsentConfirmed: z.literal(true),
});

export type PatientMigrationPreviewInput = z.infer<typeof patientMigrationPreviewSchema>;

export const patientMigrationCommitSchema = z.object({
  ownerConsentConfirmed: z.literal(true),
  rows: z.array(createPatientSchema).min(1).max(MAX_PATIENT_ROWS),
});

export type PatientMigrationCommitInput = z.infer<typeof patientMigrationCommitSchema>;

export interface WebsiteMigrationPreviewResult {
  sourceUrl: string;
  finalUrl: string;
  fetchedAt: string;
  extracted: {
    clinicName: string;
    tagline: string;
    heroHeadline: string;
    aboutText: string;
    phones: string[];
    emails: string[];
    whatsappLinks: string[];
    socialLinks: string[];
    suggestedServices: string[];
    logoUrl: string | null;
  };
}

export interface PatientMigrationPreviewRow {
  rowNumber: number;
  status: 'ready' | 'duplicate' | 'invalid';
  data: CreatePatientInput | null;
  reason?: string;
}

export interface PatientMigrationPreviewResult {
  totalRows: number;
  readyCount: number;
  duplicateCount: number;
  invalidCount: number;
  rows: PatientMigrationPreviewRow[];
}

export interface PatientMigrationCommitResult {
  createdCount: number;
  skippedDuplicateCount: number;
  failedCount: number;
  results: Array<{
    rowNumber: number;
    patientNumber: string;
    status: 'created' | 'duplicate' | 'failed';
    patientId?: string;
    reason?: string;
  }>;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  const version = isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (
      normalized === '::' ||
      normalized === '::1' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb') ||
      normalized.startsWith('ff')
    ) {
      return true;
    }
    if (normalized.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(normalized.slice('::ffff:'.length));
    }
    return false;
  }
  return true;
}

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/giu, ' ')
    .replace(/&amp;/giu, '&')
    .replace(/&quot;/giu, '"')
    .replace(/&#39;|&apos;/giu, "'")
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&#(\d+);/gu, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/giu, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

export function stripHtmlTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/gu, ' '))
    .replace(/\s+/gu, ' ')
    .trim();
}

export function extractClinicWebsiteData(html: string, baseUrl: string): WebsiteMigrationPreviewResult['extracted'] {
  const cleaned = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/giu, ' ');

  const metaContent = (attrName: string, attrValue: string): string => {
    const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    const patterns = [
      new RegExp(`<meta\\b[^>]*${attrName}\\s*=\\s*["']${escaped}["'][^>]*content\\s*=\\s*["']([^"']+)["']`, 'iu'),
      new RegExp(`<meta\\b[^>]*content\\s*=\\s*["']([^"']+)["'][^>]*${attrName}\\s*=\\s*["']${escaped}["']`, 'iu'),
    ];
    for (const pattern of patterns) {
      const match = cleaned.match(pattern);
      if (match?.[1]) return decodeHtmlEntities(match[1]).replace(/\s+/gu, ' ').trim();
    }
    return '';
  };

  const titleMatch = cleaned.match(/<title\b[^>]*>([\s\S]*?)<\/title>/iu);
  const rawTitle = titleMatch ? stripHtmlTags(titleMatch[1]) : '';
  const ogSiteName = metaContent('property', 'og:site_name');
  const ogTitle = metaContent('property', 'og:title');
  const clinicName = (ogSiteName || rawTitle.split(/\s*[|\-–—]\s*/u)[0] || ogTitle || '').slice(0, 120);

  const tagline = (
    metaContent('property', 'og:description') ||
    metaContent('name', 'description') ||
    ''
  ).slice(0, 280);

  const h1Match = cleaned.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/iu);
  const heroHeadline = (h1Match ? stripHtmlTags(h1Match[1]) : clinicName).slice(0, 160);

  const paragraphs = Array.from(cleaned.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/giu))
    .map((m) => stripHtmlTags(m[1]))
    .filter((p) => p.length >= 40 && p.length <= 420);
  const aboutText = (paragraphs[0] || tagline || '').slice(0, 420);

  const plainText = stripHtmlTags(cleaned);
  const phoneMatches = plainText.match(/(?:\+966|00966|05\d|\+\d{1,3}[\s.-]?)\d[\d\s.-]{6,14}\d/gu) || [];
  const phones = Array.from(
    new Set(
      phoneMatches
        .map((p) => p.replace(/\s+/gu, ' ').trim())
        .filter((p) => {
          const digits = p.replace(/\D/gu, '').length;
          return digits >= 8 && digits <= 15;
        }),
    ),
  ).slice(0, 6);

  const emailMatches = plainText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gu) || [];
  const emails = Array.from(new Set(emailMatches.map((e) => e.toLowerCase()))).slice(0, 5);

  const hrefs = Array.from(cleaned.matchAll(/href\s*=\s*["']([^"'#]+)["']/giu)).map((m) => m[1].trim());
  const whatsappLinks = Array.from(
    new Set(hrefs.filter((h) => /^https?:\/\/(?:wa\.me|api\.whatsapp\.com)\//iu.test(h))),
  ).slice(0, 3);

  const socialLinks = Array.from(
    new Set(
      hrefs.filter((h) =>
        /^https?:\/\/(?:www\.)?(?:instagram\.com|x\.com|twitter\.com|snapchat\.com|tiktok\.com|linkedin\.com|maps\.google\.com|goo\.gl\/maps)\//iu.test(
          h,
        ),
      ),
    ),
  ).slice(0, 6);

  const headingMatches = Array.from(cleaned.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/giu))
    .map((m) => stripHtmlTags(m[1]))
    .filter((h) => h.length >= 3 && h.length <= 80 && h !== heroHeadline && h !== clinicName);
  const suggestedServices = Array.from(new Set(headingMatches)).slice(0, 12);

  const rawLogo =
    metaContent('property', 'og:image') ||
    cleaned.match(/<link\b[^>]*rel\s*=\s*["'][^"']*icon[^"']*["'][^>]*href\s*=\s*["']([^"']+)["']/iu)?.[1] ||
    '';
  let logoUrl: string | null = null;
  if (rawLogo) {
    try {
      const resolved = new URL(rawLogo, baseUrl);
      if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
        logoUrl = resolved.toString();
      }
    } catch {
      logoUrl = null;
    }
  }

  return {
    clinicName,
    tagline,
    heroHeadline,
    aboutText,
    phones,
    emails,
    whatsappLinks,
    socialLinks,
    suggestedServices,
    logoUrl,
  };
}

export function parseCsvRecords(rawText: string): Array<Record<string, string>> {
  const text = rawText.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').trim();
  if (!text) return [];
  const firstLine = text.split('\n', 1)[0] || '';
  const delimiter = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';

  const rows: string[][] = [];
  let current: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      current.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      current.push(field.trim());
      if (current.some((cell) => cell.length > 0)) rows.push(current);
      current = [];
      field = '';
    } else {
      field += ch;
    }
  }
  current.push(field.trim());
  if (current.some((cell) => cell.length > 0)) rows.push(current);

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      if (header) record[header] = cells[idx] ?? '';
    });
    return record;
  });
}

const HEADER_ALIASES: Record<string, string[]> = {
  patientNumber: ['patientnumber', 'patient_number', 'filenumber', 'file_number', 'mrn', 'رقم الملف', 'رقم المريض'],
  firstName: ['firstname', 'first_name', 'الاسم الأول', 'الاسم الاول'],
  middleName: ['middlename', 'middle_name', 'الاسم الأوسط', 'اسم الأب'],
  lastName: ['lastname', 'last_name', 'اسم العائلة', 'اللقب', 'الاسم الأخير'],
  fullName: ['fullname', 'full_name', 'name', 'patientname', 'الاسم', 'الاسم الكامل', 'اسم المريض'],
  phone: ['phone', 'mobile', 'phonenumber', 'الجوال', 'رقم الجوال', 'الهاتف', 'رقم الهاتف'],
  email: ['email', 'البريد', 'البريد الإلكتروني', 'الايميل'],
  dateOfBirth: ['dateofbirth', 'dob', 'birthdate', 'تاريخ الميلاد'],
  gender: ['gender', 'sex', 'الجنس'],
  nationalId: ['nationalid', 'national_id', 'idnumber', 'iqama', 'الهوية', 'رقم الهوية'],
  address: ['address', 'العنوان'],
};

function pickMappedValue(record: Record<string, unknown>, field: keyof typeof HEADER_ALIASES): string {
  const aliases = HEADER_ALIASES[field];
  for (const [key, value] of Object.entries(record)) {
    const normKey = key.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ');
    const compactKey = normKey.replace(/[\s_-]+/gu, '');
    if (aliases.some((alias) => alias === normKey || alias.replace(/[\s_-]+/gu, '') === compactKey)) {
      const str = value == null ? '' : String(value).trim();
      if (str) return str;
    }
  }
  return '';
}

function mapRawRowToPatientInput(
  record: Record<string, unknown>,
  rowNumber: number,
): Record<string, unknown> {
  let firstName = pickMappedValue(record, 'firstName');
  let middleName = pickMappedValue(record, 'middleName');
  let lastName = pickMappedValue(record, 'lastName');
  const fullName = pickMappedValue(record, 'fullName');

  if ((!firstName || !lastName) && fullName) {
    const parts = fullName.split(/\s+/u).filter(Boolean);
    if (!firstName && parts.length >= 1) firstName = parts[0];
    if (!lastName && parts.length >= 2) lastName = parts[parts.length - 1];
    if (!middleName && parts.length >= 3) middleName = parts.slice(1, -1).join(' ');
    if (!lastName && firstName) lastName = '-';
  }

  const rawNumber = pickMappedValue(record, 'patientNumber');
  const patientNumber = rawNumber || `IMP-${String(rowNumber).padStart(4, '0')}`;
  const phone = pickMappedValue(record, 'phone');
  const email = pickMappedValue(record, 'email');
  const dateOfBirth = pickMappedValue(record, 'dateOfBirth');
  const gender = pickMappedValue(record, 'gender');
  const nationalId = pickMappedValue(record, 'nationalId');
  const address = pickMappedValue(record, 'address');

  return {
    patientNumber,
    firstName,
    ...(middleName ? { middleName } : {}),
    lastName,
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    ...(dateOfBirth ? { dateOfBirth } : {}),
    ...(gender ? { gender } : {}),
    ...(nationalId ? { nationalId } : {}),
    ...(address ? { address } : {}),
  };
}

@Injectable()
export class ClinicMigrationService {
  constructor(@Inject(PatientService) private readonly patients: PatientService) {}

  private async assertSafePublicUrl(rawUrl: string): Promise<URL> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new BadRequestException({
        code: 'MIGRATION_URL_INVALID',
        message: 'رابط الموقع غير صالح.',
      });
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new BadRequestException({
        code: 'MIGRATION_URL_INVALID',
        message: 'يُسمح فقط بروابط http وhttps العامة.',
      });
    }
    if (parsed.username || parsed.password) {
      throw new BadRequestException({
        code: 'MIGRATION_URL_INVALID',
        message: 'لا يُسمح بتضمين بيانات اعتماد داخل الرابط.',
      });
    }
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
      throw new BadRequestException({
        code: 'MIGRATION_URL_INVALID',
        message: 'يُسمح فقط بالمنافذ القياسية (80 / 443).',
      });
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      throw new BadRequestException({
        code: 'MIGRATION_URL_BLOCKED',
        message: 'لا يمكن سحب البيانات من عناوين داخلية أو محلية.',
      });
    }
    if (isIP(host)) {
      if (isPrivateOrReservedIp(host)) {
        throw new BadRequestException({
          code: 'MIGRATION_URL_BLOCKED',
          message: 'لا يمكن سحب البيانات من عنوان شبكة خاصة.',
        });
      }
      return parsed;
    }
    let resolved: Array<{ address: string }>;
    try {
      resolved = await lookup(host, { all: true });
    } catch {
      throw new UnprocessableEntityException({
        code: 'MIGRATION_URL_UNREACHABLE',
        message: 'تعذّر الوصول إلى نطاق الموقع المدخل.',
      });
    }
    if (!resolved.length || resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
      throw new BadRequestException({
        code: 'MIGRATION_URL_BLOCKED',
        message: 'النطاق يشير إلى عنوان داخلي غير مسموح بسحبه.',
      });
    }
    return parsed;
  }

  async previewWebsiteImport(input: WebsiteMigrationPreviewInput): Promise<WebsiteMigrationPreviewResult> {
    let currentUrl = await this.assertSafePublicUrl(input.url);
    let response: Response | null = null;

    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
      try {
        response = await fetch(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          headers: {
            'user-agent': 'ThanarahClinicMigrationBot/1.0 (+https://thanarah.com)',
            accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          },
        });
      } catch {
        throw new UnprocessableEntityException({
          code: 'MIGRATION_FETCH_FAILED',
          message: 'تعذّر الاتصال بالموقع أو انتهت مهلة الاستجابة.',
        });
      }

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location || redirectCount === MAX_REDIRECTS) {
          throw new UnprocessableEntityException({
            code: 'MIGRATION_REDIRECT_BLOCKED',
            message: 'تجاوز الموقع الحد المسموح لإعادة التوجيه.',
          });
        }
        currentUrl = await this.assertSafePublicUrl(new URL(location, currentUrl).toString());
        continue;
      }
      break;
    }

    if (!response || !response.ok) {
      throw new UnprocessableEntityException({
        code: 'MIGRATION_HTTP_ERROR',
        message: `أعاد الموقع حالة غير متوقعة (${response?.status ?? 0}).`,
      });
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      throw new UnprocessableEntityException({
        code: 'MIGRATION_UNSUPPORTED_CONTENT',
        message: 'الرابط لا يعيد صفحة ويب HTML صالحة للاستيراد.',
      });
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > MAX_HTML_BYTES) {
      throw new UnprocessableEntityException({
        code: 'MIGRATION_PAGE_TOO_LARGE',
        message: 'حجم الصفحة يتجاوز الحد المسموح للاستيراد الآمن (1 ميغابايت).',
      });
    }

    const html = buffer.toString('utf8');
    const extracted = extractClinicWebsiteData(html, currentUrl.toString());
    return {
      sourceUrl: input.url,
      finalUrl: currentUrl.toString(),
      fetchedAt: new Date().toISOString(),
      extracted,
    };
  }

  async previewPatientImport(
    context: TrustedTenantContext,
    input: PatientMigrationPreviewInput,
  ): Promise<PatientMigrationPreviewResult> {
    let rawRecords: Array<Record<string, unknown>>;
    if (input.format === 'csv') {
      rawRecords = parseCsvRecords(input.rawText);
    } else {
      let parsed: unknown;
      try {
        parsed = JSON.parse(input.rawText);
      } catch {
        throw new BadRequestException({
          code: 'MIGRATION_JSON_INVALID',
          message: 'ملف JSON غير صالح. تحقق من الصيغة ثم أعد المحاولة.',
        });
      }
      if (!Array.isArray(parsed)) {
        throw new BadRequestException({
          code: 'MIGRATION_JSON_INVALID',
          message: 'يجب أن يكون ملف JSON مصفوفة من سجلات المرضى.',
        });
      }
      rawRecords = parsed.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
    }

    if (rawRecords.length > MAX_PATIENT_ROWS) {
      throw new BadRequestException({
        code: 'MIGRATION_ROW_LIMIT',
        message: `الحد الأقصى للدفعة الواحدة هو ${MAX_PATIENT_ROWS} سجل مريض.`,
      });
    }

    const existingList = await this.patients.list(context, { limit: 100, offset: 0 });
    const existingNumbers = new Set(
      (existingList.items || []).map((p) => p.patientNumber.trim().toLowerCase()),
    );
    const seenBatchNumbers = new Set<string>();

    const rows: PatientMigrationPreviewRow[] = [];
    let readyCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;

    rawRecords.forEach((record, index) => {
      const rowNumber = index + 1;
      const candidate = mapRawRowToPatientInput(record, rowNumber);
      const parsed = createPatientSchema.safeParse(candidate);
      if (!parsed.success) {
        invalidCount += 1;
        rows.push({
          rowNumber,
          status: 'invalid',
          data: null,
          reason: parsed.error.issues[0]?.message || 'بيانات المريض ناقصة أو غير صالحة.',
        });
        return;
      }

      const normNumber = parsed.data.patientNumber.trim().toLowerCase();
      if (existingNumbers.has(normNumber) || seenBatchNumbers.has(normNumber)) {
        duplicateCount += 1;
        rows.push({
          rowNumber,
          status: 'duplicate',
          data: parsed.data,
          reason: 'رقم الملف مكرر بالفعل في العيادة أو ضمن نفس الملف.',
        });
        return;
      }

      seenBatchNumbers.add(normNumber);
      readyCount += 1;
      rows.push({
        rowNumber,
        status: 'ready',
        data: parsed.data,
      });
    });

    return {
      totalRows: rawRecords.length,
      readyCount,
      duplicateCount,
      invalidCount,
      rows,
    };
  }

  async commitPatientImport(
    context: TrustedTenantContext,
    input: PatientMigrationCommitInput,
    actor: AuthenticatedPlatformUser,
    auditContext: PatientAuditContext,
  ): Promise<PatientMigrationCommitResult> {
    let createdCount = 0;
    let skippedDuplicateCount = 0;
    let failedCount = 0;
    const results: PatientMigrationCommitResult['results'] = [];

    for (let i = 0; i < input.rows.length; i += 1) {
      const row = input.rows[i];
      const rowNumber = i + 1;
      try {
        const created = await this.patients.create(context, row, actor, auditContext);
        createdCount += 1;
        results.push({
          rowNumber,
          patientNumber: created.patientNumber,
          status: 'created',
          patientId: created.id,
        });
      } catch (error) {
        const err = error as { getResponse?: () => { code?: string }; code?: string; message?: string };
        const code = err?.getResponse?.()?.code || err?.code || '';
        if (code === 'PATIENT_NUMBER_CONFLICT' || code === 'PATIENT_DUPLICATE_POSSIBLE') {
          skippedDuplicateCount += 1;
          results.push({
            rowNumber,
            patientNumber: row.patientNumber,
            status: 'duplicate',
            reason: 'تم تخطي السجل لوجود مريض مطابق أو رقم ملف مستخدم مسبقاً.',
          });
        } else {
          failedCount += 1;
          results.push({
            rowNumber,
            patientNumber: row.patientNumber,
            status: 'failed',
            reason: 'تعذّر حفظ هذا السجل.',
          });
        }
      }
    }

    return {
      createdCount,
      skippedDuplicateCount,
      failedCount,
      results,
    };
  }
}
