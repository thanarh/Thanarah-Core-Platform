import { createHash } from 'node:crypto';
import type { ClientSession, Db, Document } from 'mongodb';
import type { PlatformMongoClientManager } from '../../platform-mongo/platform-mongo.client.manager';

export const digest = (value: string) => createHash('sha384').update(value).digest('hex');
export const records = (db: Db, name: string) => db.collection<Document & { _id: string }>(name);

export async function revokeSessions(
  db: Db,
  session: ClientSession,
  userId: string,
  reason: string,
) {
  await records(db, 'platform_sessions').updateMany(
    { userId, status: 'ACTIVE' },
    {
      $set: {
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedBy: userId,
        revocationReason: reason,
      },
    },
    { session },
  );
}

// Reserve before any comparison or external effect. A failed/uncertain delivery
// still spends its slot. Each identity has one bounded rolling history.
export async function reservePortalAttempt(
  manager: PlatformMongoClientManager,
  account: string,
  tenant: string,
  patient: string,
  kind: 'send' | 'verify',
  operationId: string,
) {
  const db = await manager.getDatabase();
  const limits = records(db, 'patient_claim_limits');
  return manager.withTransaction(
    async (session) => {
      const now = Date.now();
      const changes = [];
      for (const _id of [`account:${account}`, `patient:${tenant}:${patient}`]) {
        const prior = await limits.findOne({ _id }, { session });
        const sends = (prior?.sends ?? []).filter((s: { at: number }) => s.at > now - 86400000) as {
          at: number;
          operationId: string;
        }[];
        const attempts = (prior?.attempts ?? []).filter(
          (at: number) => at > now - 86400000,
        ) as number[];
        if (attempts.length >= 10) return false;
        if (kind === 'send') {
          if (
            sends.length >= 5 ||
            sends.some((s) => s.operationId === operationId || s.at > now - 60000)
          )
            return false;
          sends.push({ at: now, operationId });
        } else attempts.push(now);
        changes.push({ _id, sends, attempts });
      }
      for (const change of changes)
        await limits.replaceOne({ _id: change._id }, change, { session, upsert: true });
      return true;
    },
    { writeConcern: { w: 'majority' }, readConcern: { level: 'snapshot' } },
  );
}
