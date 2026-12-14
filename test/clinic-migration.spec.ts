import { describe, expect, it, vi } from 'vitest';
import {
  ClinicMigrationService,
  extractClinicWebsiteData,
  isPrivateOrReservedIp,
  parseCsvRecords,
} from '../src/tenant/clinic-migration.service';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';
import type { PatientService } from '../src/tenant/patient.service';

describe('ClinicMigrationService', () => {
  const mockContext = {
    tenantId: 'tenant-1',
    membershipId: 'membership-1',
  } as unknown as TrustedTenantContext;

  it('blocks private, loopback, link-local, and metadata IPs (SSRF guard)', () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('172.16.4.2')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.1')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
  });

  it('rejects localhost and private URLs in previewWebsiteImport', async () => {
    const patients = { list: vi.fn(), create: vi.fn() } as unknown as PatientService;
    const service = new ClinicMigrationService(patients);

    await expect(
      service.previewWebsiteImport({
        url: 'http://localhost:5000/',
        ownerConsentConfirmed: true,
      }),
    ).rejects.toThrow();

    await expect(
      service.previewWebsiteImport({
        url: 'http://169.254.169.254/latest/meta-data/',
        ownerConsentConfirmed: true,
      }),
    ).rejects.toThrow();

    await expect(
      service.previewWebsiteImport({
        url: 'https://user:pass@example.com/',
        ownerConsentConfirmed: true,
      }),
    ).rejects.toThrow();
  });

  it('extracts Arabic clinic website metadata, phones, emails, WhatsApp, and services', () => {
    const html = `
      <!doctype html>
      <html lang="ar" dir="rtl">
        <head>
          <title>عيادة النور التخصصية | الرياض</title>
          <meta property="og:site_name" content="عيادة النور التخصصية" />
          <meta name="description" content="رعاية طبية شاملة لطب الأسنان والجلدية في الرياض." />
          <meta property="og:image" content="/images/logo.png" />
        </head>
        <body>
          <h1>رعاية صحية متكاملة لأسرتك</h1>
          <p>نقدّم في عيادة النور التخصصية خدمات طبية متقدمة بأحدث الأجهزة الطبية وفريق استشاري معتمد في الرياض.</p>
          <h2>طب الأسنان التجميلي</h2>
          <h3>الأمراض الجلدية والليزر</h3>
          <a href="https://wa.me/966501234567">واتساب</a>
          <a href="https://instagram.com/alnoorclinic">انستغرام</a>
          <footer>للحجز: +966 50 123 4567 | info@alnoor-clinic.example</footer>
        </body>
      </html>
    `;
    const extracted = extractClinicWebsiteData(html, 'https://alnoor-clinic.example/');
    expect(extracted.clinicName).toBe('عيادة النور التخصصية');
    expect(extracted.heroHeadline).toBe('رعاية صحية متكاملة لأسرتك');
    expect(extracted.tagline).toContain('الرياض');
    expect(extracted.phones).toContain('+966 50 123 4567');
    expect(extracted.emails).toContain('info@alnoor-clinic.example');
    expect(extracted.whatsappLinks).toContain('https://wa.me/966501234567');
    expect(extracted.socialLinks).toContain('https://instagram.com/alnoorclinic');
    expect(extracted.suggestedServices).toEqual([
      'طب الأسنان التجميلي',
      'الأمراض الجلدية والليزر',
    ]);
    expect(extracted.logoUrl).toBe('https://alnoor-clinic.example/images/logo.png');
  });

  it('parses Arabic & English CSV patient exports and detects duplicates before commit', async () => {
    const csv = [
      'رقم الملف,الاسم الكامل,رقم الجوال,البريد الإلكتروني',
      'P-1001,سارة أحمد العتيبي,+966501112233,sara@example.test',
      'P-EXIST,خالد محمد الحربي,+966509998877,khaled@example.test',
      'P-1001,سارة مكررة,+966501112244,dup@example.test',
      'P-BAD,,not-a-phone,bad-email',
    ].join('\n');

    expect(parseCsvRecords(csv)).toHaveLength(4);

    const patients = {
      list: vi.fn().mockResolvedValue({
        items: [{ id: 'existing-1', patientNumber: 'P-EXIST' }],
      }),
      create: vi.fn().mockResolvedValue({ id: 'new-1', patientNumber: 'P-1001' }),
    } as unknown as PatientService;

    const service = new ClinicMigrationService(patients);
    const preview = await service.previewPatientImport(mockContext, {
      format: 'csv',
      rawText: csv,
      ownerConsentConfirmed: true,
    });

    expect(preview.totalRows).toBe(4);
    expect(preview.readyCount).toBe(1);
    expect(preview.duplicateCount).toBe(2);
    expect(preview.invalidCount).toBe(1);
    expect(preview.rows[0].data?.firstName).toBe('سارة');
    expect(preview.rows[0].data?.middleName).toBe('أحمد');
    expect(preview.rows[0].data?.lastName).toBe('العتيبي');

    const readyRows = preview.rows.filter((r) => r.status === 'ready' && r.data).map((r) => r.data!);
    const commit = await service.commitPatientImport(
      mockContext,
      { ownerConsentConfirmed: true, rows: readyRows },
      { userId: 'u-1', email: 'owner@example.test' } as never,
      { ipAddress: null, userAgent: null, requestId: null },
    );
    expect(commit.createdCount).toBe(1);
    expect(commit.failedCount).toBe(0);
  });
});
