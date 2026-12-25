import { prepareLimits } from '../communications/channel-limits';
import { reserveSend } from './journey.send-limits';
import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { SmtpEmailService } from '../email/smtp-email.service';
import { fail } from '../internal-operations/operations.errors';
import type { Account } from './journey.model';
import { collection, JourneyStore, parse } from './journey.store';

export function requireVerifiedEmail(account: Account) {
  if (!account.verifiedEmail || account.verifiedEmail !== account.email)
    fail('CUSTOMER_EMAIL_REQUIRED', 'أكّد بريدك الإلكتروني قبل رفع الملفات أو إرسال الطلب.', 403);
}

const digest = (code: string) => createHash('sha256').update(code).digest('hex');

@Injectable()
export class JourneyEmailVerification {
  constructor(
    private readonly store: JourneyStore,
    private readonly email: SmtpEmailService,
  ) {}

  async send(userId: string, ip = 'unknown') {
    await prepareLimits(await this.store.manager.getDatabase());
    const code = randomBytes(8).toString('hex');
    const to = await this.store.run(async (tx) => {
      await this.store.fence(tx);
      const account = await this.store.account(tx, userId);
      if (account.verifiedEmail === account.email) return null;
      const challenges = collection(tx, 'customer_email_challenges');
      const now = Date.now();
      const previous = await challenges.findOne({ _id: account._id }, { session: tx.session });
      if (previous?.retryAt instanceof Date && previous.retryAt.getTime() > now)
        fail('CUSTOMER_EMAIL_WAIT', 'انتظر دقيقة قبل طلب رمز جديد.', 429);
      await reserveSend(tx, 'email', account.email.toLowerCase(), ip);
      await challenges.replaceOne(
        { _id: account._id },
        {
          _id: account._id,
          email: account.email,
          digest: digest(code),
          attempts: 0,
          retryAt: new Date(now + 60_000),
          expiresAt: new Date(now + 600_000),
        },
        { session: tx.session, upsert: true },
      );
      return account.email;
    });
    if (!to) return { verified: true };
    await this.email.sendCustomerVerification(to, code);
    return { verified: false };
  }

  async verify(userId: string, input: unknown) {
    const { code } = parse(
      z
        .object({
          code: z
            .string()
            .trim()
            .toLowerCase()
            .regex(/^[0-9a-f]{16}$/u),
        })
        .strict(),
      input,
    );
    const valid = await this.store.run(async (tx) => {
      await this.store.fence(tx);
      const account = await this.store.account(tx, userId);
      if (account.verifiedEmail === account.email) return true;
      const challenges = collection(tx, 'customer_email_challenges');
      const challenge = await challenges.findOneAndUpdate(
        {
          _id: account._id,
          email: account.email,
          expiresAt: { $gt: new Date() },
          attempts: { $lt: 5 },
        },
        { $inc: { attempts: 1 } },
        { session: tx.session },
      );
      if (!challenge || challenge.digest !== digest(code)) return false;
      await challenges.deleteOne({ _id: account._id }, { session: tx.session });
      await this.store.save(tx, 'customer_accounts', account, { verifiedEmail: account.email });
      return true;
    });
    // Commit failed attempts before returning an error.
    if (!valid)
      fail(
        'CUSTOMER_EMAIL_CODE_INVALID',
        'الرمز غير صحيح أو انتهت صلاحيته. اطلب رمزًا جديدًا عند الحاجة.',
        400,
      );
    return { verified: true };
  }
}
