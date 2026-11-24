import { describe, expect, it } from 'vitest';
import {
  clinicWebsiteAvailabilityQuerySchema,
  clinicWebsiteBookingRequestInputSchema,
} from '../src/tenant/clinic-website.dto';

const doctorId = '7b2207ae-cf3f-46b9-a31c-2c13c5ea1bd5';

describe('public clinic website availability inputs', () => {
  it('rejects invalid calendar dates and time preferences without a doctor', () => {
    expect(
      clinicWebsiteAvailabilityQuerySchema.safeParse({
        date: '2026-02-30',
        doctorId,
      }).success,
    ).toBe(false);
    expect(
      clinicWebsiteBookingRequestInputSchema.safeParse({
        fullName: 'Synthetic Visitor',
        phone: '0500000000',
        consentAccepted: true,
        requestedDate: '2026-02-30',
        requestedStartsAt: '2026-03-01T06:00:00.000Z',
        requestedEndsAt: '2026-03-01T06:30:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      clinicWebsiteBookingRequestInputSchema.safeParse({
        fullName: 'Synthetic Visitor',
        phone: '0500000000',
        consentAccepted: true,
        requestedDate: '2026-03-01',
        requestedStartsAt: '2026-03-01T06:00:00.000Z',
        requestedEndsAt: '2026-03-01T06:30:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('accepts a complete local date query and a doctor-bound time preference', () => {
    expect(
      clinicWebsiteAvailabilityQuerySchema.safeParse({
        date: '2026-03-01',
        doctorId,
      }).success,
    ).toBe(true);
    expect(
      clinicWebsiteBookingRequestInputSchema.safeParse({
        fullName: 'Synthetic Visitor',
        phone: '0500000000',
        doctorId,
        consentAccepted: true,
        requestedDate: '2026-03-01',
        requestedStartsAt: '2026-03-01T06:00:00.000Z',
        requestedEndsAt: '2026-03-01T06:30:00.000Z',
      }).success,
    ).toBe(true);
  });
});
