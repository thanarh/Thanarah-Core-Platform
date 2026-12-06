import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const context: Record<string, unknown> = {};
runInNewContext(readFileSync('public/appointments/timezone.js', 'utf8'), context);
runInNewContext(readFileSync('public/appointments/dashboard.js', 'utf8'), context);
const dashboard = context.ThanarahClinicDashboard as {
  getFacilityDayWindow: (now: Date | string, zone: string) => {
    localDate: string;
    from: string;
    to: string;
    timeZone: string;
  };
  renderAgenda: (input: Record<string, unknown>, escapeHtml?: (value: unknown) => string) => string;
};

describe('clinic daily agenda', () => {
  it('uses the facility policy zone for the local date and end of day', () => {
    const result = dashboard.getFacilityDayWindow(
      '2026-12-06T21:30:00.000Z',
      'Asia/Riyadh',
    );
    expect(result.localDate).toBe('2026-12-07');
    expect(result.from).toBe('2026-12-06T21:30:00.000Z');
    expect(result.to).toBe('2026-12-07T21:00:00.000Z');
    expect(result.timeZone).toBe('Asia/Riyadh');
  });

  it('keeps the correct facility day across a daylight-saving transition', () => {
    const result = dashboard.getFacilityDayWindow(
      '2026-03-08T06:30:00.000Z',
      'America/New_York',
    );
    expect(result.localDate).toBe('2026-03-08');
    expect(result.to).toBe('2026-03-09T04:00:00.000Z');
  });

  it('fails closed instead of substituting a browser or UTC zone', () => {
    expect(() => dashboard.getFacilityDayWindow('2026-12-06T12:00:00.000Z', '')).toThrow();
    expect(() =>
      dashboard.getFacilityDayWindow('2026-12-06T12:00:00.000Z', 'Not/AZone'),
    ).toThrow();
  });

  it('renders explicit loading, error, and empty states', () => {
    expect(dashboard.renderAgenda({ visible: true, loading: true })).toContain('clinic-agenda-skeleton');
    expect(
      dashboard.renderAgenda({
        visible: true,
        error: 'No active policy',
        facilities: [{ id: 'facility-1', label: 'Clinic' }],
        facilityId: 'facility-1',
      }),
    ).toContain('No active policy');
    expect(
      dashboard.renderAgenda({
        visible: true,
        facilities: [{ id: 'facility-1', label: 'Clinic' }],
        facilityId: 'facility-1',
        items: [],
      }),
    ).toContain('لا توجد مواعيد مجدولة متبقية اليوم');
  });

  it('shows patient navigation only when the caller supplies an authorized link', () => {
    const html = dashboard.renderAgenda({
      visible: true,
      facilities: [{ id: 'facility-1', label: 'Clinic' }],
      facilityId: 'facility-1',
      items: [{
        id: 'appointment-1',
        time: '10:30',
        patientName: 'Synthetic Patient',
        patientHref: '/patients/?patientId=synthetic-id',
      }],
    });
    expect(html).toContain('href="/patients/?patientId=synthetic-id"');
    expect(html).toContain('data-action="open-appointment"');
    expect(html).not.toContain('NO_SHOW');
  });
});
