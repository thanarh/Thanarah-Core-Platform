import type { AppointmentBusyInterval } from './appointment.model';
import type { SchedulingPolicyRules } from './appointment-scheduling-policy.dto';
import { assertBookingWithinPolicy } from './appointment-scheduling-policy.enforcement';
import { localDateTimeToUtc } from './appointment-timezone';

export interface PublicClinicWebsiteSlot {
  startsAt: Date;
  endsAt: Date;
  localStart: string;
  localEnd: string;
}

const SLOT_STEP_MINUTES = 15;
const MAX_PUBLIC_SLOTS_PER_DAY = 160;
const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

export function buildPublicClinicWebsiteSlots(input: {
  date: string;
  doctorId: string;
  serviceId: string | null;
  policy: { timeZone: string; rules: SchedulingPolicyRules };
  busyIntervals: readonly AppointmentBusyInterval[];
  now?: Date;
}): PublicClinicWebsiteSlot[] {
  const { date, doctorId, serviceId, policy } = input;
  const now = input.now ?? new Date();
  const weekday = weekdayForDate(date);
  const operatingIntervals = policy.rules.operatingHours[weekday] ?? [];
  const provider = policy.rules.providerAvailability.find((item) => item.doctorId === doctorId);
  const providerIntervals = provider
    ? (provider.exceptions.find((item) => item.date === date)?.intervals ??
      provider.weeklyAvailability[weekday] ??
      [])
    : null;
  const durations = durationsForService(policy.rules, serviceId);
  if (!operatingIntervals.length || !durations.length) return [];

  const slots: PublicClinicWebsiteSlot[] = [];
  const busy = input.busyIntervals.filter((interval) => interval.doctorId === doctorId);
  for (const interval of operatingIntervals) {
    const intervalStart = clockMinutes(interval.start);
    const intervalEnd = clockMinutes(interval.end);
    for (
      let startMinute = intervalStart;
      startMinute < intervalEnd && slots.length < MAX_PUBLIC_SLOTS_PER_DAY;
      startMinute += SLOT_STEP_MINUTES
    ) {
      for (const durationMinutes of durations) {
        const endMinute = startMinute + durationMinutes;
        if (endMinute > intervalEnd) continue;
        if (
          providerIntervals &&
          !scheduleCovers(providerIntervals, startMinute, endMinute)
        ) {
          continue;
        }

        let startsAt: Date;
        let endsAt: Date;
        try {
          startsAt = localDateTimeToUtc(date, clockString(startMinute), policy.timeZone);
          endsAt = localDateTimeToUtc(date, clockString(endMinute), policy.timeZone);
          assertBookingWithinPolicy(
            { timeZone: policy.timeZone, rules: policy.rules },
            { doctorId, serviceId, startsAt, endsAt },
            now,
          );
        } catch {
          // Invalid, ambiguous, closed, or policy-disallowed local times are
          // never advertised as available.
          continue;
        }
        if (
          startsAt <= now ||
          busy.some(
            (appointment) =>
              appointment.startsAt < endsAt && appointment.endsAt > startsAt,
          )
        ) {
          continue;
        }
        slots.push({
          startsAt,
          endsAt,
          localStart: clockString(startMinute),
          localEnd: clockString(endMinute),
        });
      }
    }
  }
  return slots
    .sort((left, right) => left.startsAt.getTime() - right.startsAt.getTime())
    .slice(0, MAX_PUBLIC_SLOTS_PER_DAY);
}

export function publicSlotRequestMatches(
  slots: readonly PublicClinicWebsiteSlot[],
  startsAt: Date,
  endsAt: Date,
): boolean {
  return slots.some(
    (slot) =>
      slot.startsAt.getTime() === startsAt.getTime() &&
      slot.endsAt.getTime() === endsAt.getTime(),
  );
}

function durationsForService(
  rules: SchedulingPolicyRules,
  serviceId: string | null,
): number[] {
  const serviceRule = serviceId
    ? rules.serviceDurationRules.find((item) => item.serviceId === serviceId)
    : undefined;
  const durations = serviceRule?.allowedDurationsMinutes ?? rules.allowedDurationsMinutes;
  if (!rules.allowedDurationsMinutes.length) return [...durations];
  return durations.filter((duration) => rules.allowedDurationsMinutes.includes(duration));
}

function weekdayForDate(value: string): (typeof WEEKDAYS)[number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return 'sunday';
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    return 'sunday';
  }
  return WEEKDAYS[date.getUTCDay()];
}

function scheduleCovers(
  intervals: Array<{ start: string; end: string }>,
  startMinute: number,
  endMinute: number,
): boolean {
  return intervals.some(
    (interval) =>
      startMinute >= clockMinutes(interval.start) &&
      startMinute < clockMinutes(interval.end) &&
      endMinute <= clockMinutes(interval.end),
  );
}

function clockMinutes(value: string): number {
  if (value === '24:00') return 1440;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function clockString(value: number): string {
  if (value === 1440) return '24:00';
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
