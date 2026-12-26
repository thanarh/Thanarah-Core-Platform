import type { Db } from 'mongodb';
import { prepareLimits, take } from '../communications/channel-limits';

const HOUR = 3_600_000;
const ORDER_STATUS: Record<string, string> = {
  DRAFT: 'مسودة لم تُرسل بعد',
  SUBMITTED: 'قيد المراجعة',
  CHANGES_REQUESTED: 'بانتظار تعديلك',
  REJECTED: 'مرفوض',
  APPROVED: 'معتمد',
  ACTIVE: 'مفعّل',
  DELIVERED: 'تم التسليم',
  CANCELLED: 'ملغى',
};

export interface IncomingMessage {
  key?: { id?: string; remoteJid?: string; remoteJidAlt?: string; fromMe?: boolean };
  message?: {
    conversation?: string;
    extendedTextMessage?: { text?: string };
  };
  messageTimestamp?: unknown;
}

/** A recent text from one person. Groups, status updates and old backlog get no reply. */
export function incomingSender(message: IncomingMessage, now = Date.now()) {
  const key = message.key;
  const jid = key?.remoteJid?.endsWith('@lid') ? key.remoteJidAlt : key?.remoteJid;
  const digits = /^(\d{8,15})@s\.whatsapp\.net$/u.exec(jid ?? '')?.[1];
  const text = message.message?.conversation ?? message.message?.extendedTextMessage?.text;
  const sentAt = Number(message.messageTimestamp) * 1000;
  if (!digits || !key?.id || !(now - sentAt < 5 * 60_000)) return null;
  return { id: key.id, jid: jid!, phone: `+${digits}`, fromMe: !!key.fromMe, text: !!text?.trim() };
}

/**
 * Fixed wording built from the sender's own records; nothing goes to an AI service.
 * A name or order status is shared only when that phone number was verified.
 */
export async function platformReply(db: Db, phone: string, siteUrl: string): Promise<string> {
  // No address yet means no link, never a broken one.
  const portal = siteUrl ? `${siteUrl}/customer/` : '';
  const link = (label: string) => (portal ? `${label}: ${portal}` : `${label} في موقع ثنارة.`);
  const accounts = db.collection('customer_accounts');
  const verified = await accounts.findOne({
    'phoneVerification.status': 'VERIFIED',
    'phoneVerification.phoneE164': phone,
  });
  if (verified) {
    const order = await db
      .collection('customer_orders')
      .find({ customerId: verified._id })
      .sort({ createdAt: -1 })
      .limit(1)
      .next();
    const status = order && ORDER_STATUS[String(order.status)];
    return [
      `أهلًا ${String(verified.fullName).split(/\s+/u)[0]} 👋 معك ثنارة.`,
      status ? `حالة آخر طلب لك: ${status}.` : 'حسابك مسجل عندنا.',
      link('التفاصيل في حسابك'),
      'اكتب استفسارك وسيرد عليك الفريق.',
    ].join('\n');
  }
  if (await accounts.findOne({ 'profile.phoneE164': phone })) {
    return `أهلًا، معك ثنارة 👋\nيوجد حساب مسجل فيه هذا الرقم. ${link('للاطلاع على بياناتك سجّل الدخول')}\nاكتب استفسارك وسيرد عليك الفريق.`;
  }
  return `أهلًا بك في ثنارة 👋\nنظام لإدارة العيادات ومواقعها. ${link('للتعرف على الباقات أو فتح حساب')}\nاكتب استفسارك وسيرد عليك الفريق.`;
}

/**
 * Decides whether to answer. One greeting per person in 12 hours, and none for a day
 * after someone on the team writes to them from the phone.
 */
export async function autoReply(
  db: Db,
  message: IncomingMessage,
  siteUrl: string,
  send: (jid: string, text: string) => Promise<unknown>,
): Promise<boolean> {
  const sender = incomingSender(message);
  if (!sender) return false;
  await prepareLimits(db);
  const quiet = db.collection<{ _id: string; until: Date }>('platform_wa_quiet');
  if (sender.fromMe) {
    await quiet.updateOne(
      { _id: sender.phone },
      { $set: { until: new Date(Date.now() + 24 * HOUR) } },
      { upsert: true },
    );
    return false;
  }
  if (!sender.text) return false;
  if (await quiet.findOne({ _id: sender.phone, until: { $gt: new Date() } })) return false;
  if (!(await take(db, ['platform-wa-sender', sender.phone], 1, 12 * HOUR))) return false;
  if (!(await take(db, ['platform-wa-all'], 300, 24 * HOUR))) return false;
  await send(sender.jid, await platformReply(db, sender.phone, siteUrl));
  return true;
}
