import { createHash } from 'node:crypto';
import { MongoServerError, type Db } from 'mongodb';

export const dayMs = 86_400_000;
const ready = new WeakMap<object, Promise<string>>();
export function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

// Only a successful, majority-acknowledged conditional increment authorizes work.
// Reservations are not refunded on uncertainty, timeouts or downstream denials.
export async function reserve(
  db: Db,
  key: string,
  limit: number,
  units = 1,
  windowMs = dayMs,
): Promise<boolean> {
  if (units < 1 || units > limit) return false;
  const counters = db.collection<{ _id: string; used: number; expiresAt: Date }>(
    'public_resource_limits',
  );
  const owner = db.client ?? db;
  let index = ready.get(owner);
  if (!index) {
    index = counters.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    ready.set(owner, index);
    index.catch(() => ready.delete(owner));
  }
  await index;
  const bucket = Math.floor(Date.now() / windowMs);
  try {
    const result = await counters.updateOne(
      { _id: `${bucket}:${digest(key)}`, used: { $lte: limit - units } },
      { $inc: { used: units }, $setOnInsert: { expiresAt: new Date((bucket + 2) * windowMs) } },
      { upsert: true, writeConcern: { w: 'majority' } },
    );
    return result.acknowledged && result.modifiedCount + result.upsertedCount === 1;
  } catch (error) {
    // Exhausted buckets fail the predicate and cannot upsert the same _id.
    if (error instanceof MongoServerError && error.code === 11000) return false;
    throw error;
  }
}

// Stateless work challenge. Inquiry proofs bind to a unique operation; assistant
// proofs additionally consume a single-use reservation before any paid work.
export function validProof(subject: string, proof?: string): boolean {
  if (typeof proof !== 'string' || !/^\d{13}:\d{1,7}$/u.test(proof)) return false;
  if (Math.abs(Date.now() - Number(proof.slice(0, 13))) > 300_000) return false;
  return digest(`${subject}:${proof}`).startsWith('000');
}
