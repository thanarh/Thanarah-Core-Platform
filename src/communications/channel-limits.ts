import { HttpException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Db, ClientSession } from 'mongodb';

export const HOUR = 3600000;
export const DAY = 24 * HOUR;
const limits = (db: Db) =>
  db.collection<{ _id: string; count: number; expiresAt: Date }>('communication_limits');
const ready = new WeakMap<Db['client'], Set<string>>();
export async function prepareLimits(db: Db): Promise<void> {
  const names = ready.get(db.client);
  if (names?.has(db.databaseName)) return;
  await limits(db).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  if (db.client) ready.set(db.client, (names ?? new Set<string>()).add(db.databaseName));
}
export function duplicate(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'code' in error && error.code === 11000;
}
// Atomic conditional upsert. A full bucket cannot match, and _id prevents a second one.
export async function take(
  db: Db,
  key: string[],
  max: number,
  period = DAY,
  session?: ClientSession,
  once = false,
): Promise<boolean> {
  const now = Date.now();
  const start = once ? now : now - (now % period);
  const _id = createHash('sha256')
    .update(JSON.stringify([key, once ? null : start]))
    .digest('hex');
  try {
    await limits(db).updateOne(
      { _id, count: { $lt: max } },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(start + period) } },
      { upsert: true, session },
    );
    return true;
  } catch (error) {
    if (duplicate(error)) return false;
    throw error;
  }
}
export async function requireBudget(
  db: Db,
  key: string[],
  max: number,
  period = DAY,
): Promise<void> {
  if (!(await take(db, key, max, period)))
    throw new HttpException('تم بلوغ حد استخدام قناة الاتصال.', 429);
}
