import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import type { JourneyTx } from './journey.store';
import { JourneyStore, collection, stored } from './journey.store';
import { SmtpEmailService } from '../email/smtp-email.service';

const finalTermsOutboxSchema = z
  .object({
    _id: z.string().min(1),
    kind: z.literal('CUSTOMER_FINAL_TERMS'),
    status: z.enum(['PENDING', 'SENDING', 'SENT', 'FAILED']),
    to: z.string().email(),
    customerName: z.string().min(1).max(120),
    orderId: z.string().uuid(),
    termsVersion: z.number().int().positive(),
    termsText: z.string().min(20).max(10000),
    attempts: z.number().int().nonnegative(),
    leaseUntil: z.date().nullable(),
    sentAt: z.date().nullable(),
    createdAt: z.date(),
  })
  .strict();

type FinalTermsOutbox = z.infer<typeof finalTermsOutboxSchema>;

function outboxId(orderId: string, termsVersion: number): string {
  return `customer-final-terms:${orderId}:v${termsVersion}`;
}

@Injectable()
export class JourneyEmailDelivery {
  constructor(
    private readonly store: JourneyStore,
    private readonly email: SmtpEmailService,
  ) {}

  async queueFinalTerms(
    tx: JourneyTx,
    input: Omit<
      FinalTermsOutbox,
      '_id' | 'kind' | 'status' | 'attempts' | 'leaseUntil' | 'sentAt' | 'createdAt'
    >,
  ): Promise<void> {
    const id = outboxId(input.orderId, input.termsVersion);
    await collection(tx, 'customer_email_outbox').updateOne(
      { _id: id },
      {
        $setOnInsert: {
          _id: id,
          kind: 'CUSTOMER_FINAL_TERMS',
          status: 'PENDING',
          ...input,
          attempts: 0,
          leaseUntil: null,
          sentAt: null,
          createdAt: new Date(),
        },
      },
      { upsert: true, session: tx.session },
    );
  }

  async deliverFinalTerms(orderId: string, termsVersion: number): Promise<void> {
    const id = outboxId(orderId, termsVersion);
    const db = await this.store.manager.getDatabase();
    const outbox = db.collection<{ _id: string } & Record<string, unknown>>(
      'customer_email_outbox',
    );
    const now = new Date();
    const claimed = await outbox.findOneAndUpdate(
      {
        _id: id,
        $or: [
          { status: 'PENDING' },
          { status: 'FAILED' },
          { status: 'SENDING', leaseUntil: { $lte: now } },
        ],
      },
      {
        $set: { status: 'SENDING', leaseUntil: new Date(now.getTime() + 120_000) },
        $inc: { attempts: 1 },
      } as never,
      { returnDocument: 'after' },
    );
    if (!claimed) {
      const existing = await outbox.findOne({ _id: id });
      if (existing && existing.status === 'SENT') return;
      throw new ServiceUnavailableException({
        code: 'CUSTOMER_EMAIL_DELIVERY_IN_PROGRESS',
        message: 'يجري إرسال الشروط بالفعل؛ انتظر قليلًا ثم أعد المحاولة.',
      });
    }

    const message = stored(finalTermsOutboxSchema, claimed);
    try {
      await this.email.sendCustomerFinalTerms({
        to: message.to,
        customerName: message.customerName,
        orderId: message.orderId,
        termsVersion: message.termsVersion,
        termsText: message.termsText,
      });
    } catch (error) {
      await outbox.updateOne(
        { _id: id, status: 'SENDING' },
        { $set: { status: 'FAILED', leaseUntil: null } },
      );
      throw error;
    }

    await outbox.updateOne(
      { _id: id, status: 'SENDING' },
      { $set: { status: 'SENT', leaseUntil: null, sentAt: new Date() } },
    );
  }
}
