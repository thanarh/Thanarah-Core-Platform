import type { ClientSession, Db, Document } from 'mongodb';
import { documentTimestamps, facilitySchema, newStableId } from './platform-mongo.models';

export const DEFAULT_CLINIC_TIME_ZONE = 'Asia/Riyadh';

type Row = Document & { _id: string };

/**
 * Gives a new clinic a main facility with an active Riyadh scheduling policy, so
 * the daily agenda works on first sign-in. Clinics that already have a facility
 * are left alone. Working hours stay empty until the clinic sets them.
 */
export async function ensureDefaultClinicFacility(
  db: Db,
  input: { tenantId: string; clinicName: string; actorUserId: string },
  session?: ClientSession,
): Promise<void> {
  const { tenantId, actorUserId } = input;
  if (await db.collection('facilities').findOne({ tenantId }, { session })) return;

  const now = new Date();
  const facility = facilitySchema.parse({
    _id: newStableId(),
    ...documentTimestamps(now),
    schemaVersion: 1,
    tenantId,
    name: input.clinicName.trim().slice(0, 191),
    status: 'ACTIVE',
    statusChangedAt: now,
    suspendedAt: null,
    deactivatedAt: null,
  });
  await db.collection<Row>('facilities').insertOne(facility, { session });

  const policy = {
    tenantId,
    facilityId: facility._id,
    status: 'ACTIVE',
    timeZone: DEFAULT_CLINIC_TIME_ZONE,
    rules: {
      operatingHours: {},
      providerAvailability: [],
      allowedDurationsMinutes: [],
      serviceDurationRules: [],
      bookingHorizonDays: null,
      minimumAdvanceNoticeMinutes: null,
      minimumCancellationNoticeMinutes: null,
      minimumRescheduleNoticeMinutes: null,
    },
    version: 1,
    createdAt: now,
  };
  const policyId = newStableId();
  await db
    .collection<Row>('facility_scheduling_policies')
    .insertOne({ _id: policyId, ...policy, updatedAt: now }, { session });
  await db
    .collection<Row>('facility_scheduling_policy_revisions')
    .insertOne(
      { _id: newStableId(), ...policy, policyId, actorUserId, action: 'CREATED' },
      { session },
    );
}
