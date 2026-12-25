import { take, HOUR, DAY } from '../communications/channel-limits';
import type { JourneyTx } from './journey.store';
import { fail } from '../internal-operations/operations.errors';
export async function reserveSend(
  tx: JourneyTx,
  channel: 'email' | 'whatsapp',
  destination: string,
  ip: string,
) {
  for (const [scope, key, max, period] of [
    ['ip', ip, 10, HOUR],
    ['ip-day', ip, 30, DAY],
    ['to', destination, 3, HOUR],
    ['to-day', destination, 5, DAY],
    ['all', 'global', 500, DAY],
  ] as const) {
    if (!(await take(tx.db, [channel, scope, key], max, period, tx.session)))
      fail('CUSTOMER_OTP_RATE_LIMITED', 'بلغت الحد المسموح لرسائل التحقق. حاول لاحقًا.', 429);
  }
}
