import type { Db } from 'mongodb';
import { reserve } from '../common/public-resource-limits';

// UTF-8 bytes conservatively bound text tokens; reserve framing and full output too.
export async function reserveAssistant(
  db: Db,
  ip: string | null,
  tenant: string,
  slug: string,
  question: string,
  proof: string,
  bytes: number,
): Promise<boolean> {
  return (
    bytes <= 8192 &&
    (ip === null || (await reserve(db, `assistant:ip:${ip}`, 12))) &&
    (await reserve(db, `assistant:proof:${slug}:${question}:${proof}`, 1)) &&
    (await reserve(db, `assistant:clinic:${tenant}`, 60)) &&
    (await reserve(db, 'assistant:platform:tokens', 500_000, bytes + 256 + 280))
  );
}
