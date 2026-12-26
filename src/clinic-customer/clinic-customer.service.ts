import { HttpException, Inject, Injectable } from '@nestjs/common';
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Db, Document } from 'mongodb';
import { PasswordHasherService } from '../auth/security/password-hasher.service';
import { DAY, HOUR, prepareLimits, take } from '../communications/channel-limits';
import { ConfigService } from '../config/config.service';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import { PlatformWhatsAppBaileysService } from '../platform-whatsapp/platform-whatsapp-baileys.service';

type Row = Document & { _id: string };
interface Customer extends Row { tenantId: string; name: string; phone?: string; email?: string; passwordHash?: string }
interface Challenge extends Row { codeHmac: string; attempts: number; expiresAt: Date; sentAt: Date }

export const SESSION_MS = 30 * DAY;
const CODE_MS = 10 * 60_000;
const RESEND_MS = 60_000;

/** Accepts local Saudi and international forms, with Arabic or Latin digits. */
export function normalizeCustomerPhone(value: string): string | null {
  const latin = value.replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[\s()-]/gu, '');
  const phone = latin.startsWith('+') ? latin
    : latin.startsWith('00') ? `+${latin.slice(2)}`
      : /^05\d{8}$/u.test(latin) ? `+966${latin.slice(1)}`
        : /^5\d{8}$/u.test(latin) ? `+966${latin}` : `+${latin}`;
  return /^\+[1-9]\d{7,14}$/u.test(phone) ? phone : null;
}

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const refuse = (status: number, message: string): never => { throw new HttpException(message, status); };

/** Sign-in for a clinic's own customers. It grants no staff or platform access. */
@Injectable()
export class ClinicCustomerService {
  private dummyHash?: Promise<string>;
  private indexes?: Promise<unknown>;

  constructor(
    @Inject(PlatformMongoClientManager) private readonly mongo: PlatformMongoClientManager,
    @Inject(PasswordHasherService) private readonly passwords: PasswordHasherService,
    @Inject(PlatformWhatsAppBaileysService) private readonly whatsapp: PlatformWhatsAppBaileysService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  private async context(siteSlug: string) {
    const db = await this.mongo.getDatabase();
    const site = await db.collection<{ tenantId: string; published?: { draft?: { brand?: { name?: string } } } }>('clinic_website_sites')
      .findOne({ 'published.slug': siteSlug });
    if (!site) refuse(404, 'العيادة غير موجودة.');
    this.indexes ??= Promise.all([
      prepareLimits(db),
      db.collection('clinic_customers').createIndex({ tenantId: 1, phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } }),
      db.collection('clinic_customers').createIndex({ tenantId: 1, email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } }),
      db.collection('clinic_customer_sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('clinic_customer_challenges').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]).catch((error: unknown) => { this.indexes = undefined; throw error; });
    await this.indexes;
    return { db, tenantId: site!.tenantId, clinicName: site!.published?.draft?.brand?.name ?? 'العيادة' };
  }

  private async limit(db: Db, key: string[], max: number, period = HOUR) {
    if (!(await take(db, ['clinic-customer', ...key], max, period)))
      refuse(429, 'محاولات كثيرة. حاول لاحقًا.');
  }

  private codeHmac(tenantId: string, phone: string, code: string): string {
    return createHmac('sha256', this.config.jwtAccessSecret).update(`clinic-customer-otp|${tenantId}|${phone}|${code}`).digest('hex');
  }

  async sendCode(siteSlug: string, rawPhone: string, ip: string) {
    const { db, tenantId, clinicName } = await this.context(siteSlug);
    const phone = normalizeCustomerPhone(rawPhone) ?? refuse(400, 'رقم الجوال غير صحيح.');
    if (!(await this.whatsapp.isReadyToSend()))
      refuse(503, 'رمز واتساب غير متاح حاليًا. استخدم البريد وكلمة السر أو تواصل مع العيادة.');
    const challenges = db.collection<Challenge>('clinic_customer_challenges');
    const _id = sha(`${tenantId}|${phone}`);
    const previous = await challenges.findOne({ _id });
    if (previous && Date.now() - previous.sentAt.getTime() < RESEND_MS) refuse(429, 'انتظر دقيقة قبل طلب رمز جديد.');
    await this.limit(db, ['otp-ip', ip], 10);
    await this.limit(db, ['otp-phone', phone], 3);
    await this.limit(db, ['otp-phone-day', phone], 5, DAY);
    await this.limit(db, ['otp-all'], 500, DAY);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await challenges.replaceOne({ _id }, {
      codeHmac: this.codeHmac(tenantId, phone, code), attempts: 0, sentAt: new Date(), expiresAt: new Date(Date.now() + CODE_MS),
    } as unknown as Challenge, { upsert: true });
    try {
      await this.whatsapp.sendTextMessage(phone, `رمز الدخول إلى ${clinicName}: ${code}\nصالح لمدة 10 دقائق. لا تشاركه مع أحد.`);
    } catch {
      refuse(503, 'تعذّر تأكيد إرسال الرمز. إن لم يصلك حاول بعد دقيقة.');
    }
    return { sent: true };
  }

  async verifyCode(siteSlug: string, rawPhone: string, code: string, name: string | undefined, ip: string) {
    const { db, tenantId } = await this.context(siteSlug);
    const phone = normalizeCustomerPhone(rawPhone) ?? refuse(400, 'رقم الجوال غير صحيح.');
    await this.limit(db, ['verify-ip', ip], 30);
    const challenges = db.collection<Challenge>('clinic_customer_challenges');
    const _id = sha(`${tenantId}|${phone}`);
    const challenge = await challenges.findOneAndUpdate(
      { _id, attempts: { $lt: 5 }, expiresAt: { $gt: new Date() } }, { $inc: { attempts: 1 } },
    );
    const expected = Buffer.from(this.codeHmac(tenantId, phone, code), 'hex');
    const stored = Buffer.from(challenge?.codeHmac ?? '', 'hex');
    if (stored.length !== expected.length || !timingSafeEqual(stored, expected)) refuse(401, 'الرمز غير صحيح أو انتهت صلاحيته.');
    const used = await challenges.deleteOne({ _id, codeHmac: challenge!.codeHmac });
    if (used.deletedCount !== 1) refuse(401, 'الرمز غير صحيح أو انتهت صلاحيته.');
    const customers = db.collection<Customer>('clinic_customers');
    await customers.updateOne(
      { tenantId, phone },
      { $setOnInsert: { _id: randomUUID(), name: name?.trim() || 'عميل', createdAt: new Date() } },
      { upsert: true },
    );
    const customer = (await customers.findOne({ tenantId, phone }))!;
    return this.startSession(db, customer);
  }

  async register(siteSlug: string, input: { name: string; email: string; password: string }, ip: string) {
    const { db, tenantId } = await this.context(siteSlug);
    await this.limit(db, ['register-ip', ip], 10);
    const customer: Customer = {
      _id: randomUUID(), tenantId, name: input.name, email: input.email,
      passwordHash: await this.passwords.hash(input.password), createdAt: new Date(),
    };
    try {
      await db.collection<Customer>('clinic_customers').insertOne(customer);
    } catch (error) {
      if ((error as { code?: number }).code === 11000) refuse(409, 'هذا البريد مسجل. سجّل الدخول.');
      throw error;
    }
    return this.startSession(db, customer);
  }

  async login(siteSlug: string, input: { email: string; password: string }, ip: string) {
    const { db, tenantId } = await this.context(siteSlug);
    await this.limit(db, ['login-ip', ip], 30);
    await this.limit(db, ['login-email', tenantId, input.email], 10);
    const customer = await db.collection<Customer>('clinic_customers').findOne({ tenantId, email: input.email });
    this.dummyHash ??= this.passwords.hash(randomBytes(24).toString('hex'));
    const valid = await this.passwords.verify(customer?.passwordHash ?? (await this.dummyHash), input.password).catch(() => false);
    if (!customer || !valid) refuse(401, 'البريد أو كلمة السر غير صحيحة.');
    return this.startSession(db, customer!);
  }

  private async startSession(db: Db, customer: Customer) {
    const token = randomBytes(32).toString('base64url');
    await db.collection<Row>('clinic_customer_sessions').insertOne({
      _id: sha(token), customerId: customer._id, tenantId: customer.tenantId, expiresAt: new Date(Date.now() + SESSION_MS),
    });
    return { token, name: customer.name };
  }

  /** Requests are listed only for a phone the customer proved with a code. */
  async me(siteSlug: string, token: string | undefined) {
    const { db, tenantId } = await this.context(siteSlug);
    const session = token ? await db.collection<Row>('clinic_customer_sessions')
      .findOne({ _id: sha(token), tenantId, expiresAt: { $gt: new Date() } }) : null;
    const customer = session ? await db.collection<Customer>('clinic_customers')
      .findOne({ _id: session.customerId as string, tenantId }) : null;
    if (!customer) return { customer: null, orders: [], requests: [] };
    const phone = customer.phone;
    const mine = async (collection: string, field: string) => phone
      ? (await db.collection(collection).find({ tenantId, [field]: { $regex: `${phone.slice(-4).split('').join('\\D*')}\\D*$` } })
        .sort({ createdAt: -1 }).limit(200).toArray())
        .filter((row) => normalizeCustomerPhone(String(row[field])) === phone).slice(0, 20)
      : [];
    const [orders, requests] = await Promise.all([
      mine('tenant_commerce_orders', 'customerPhone'), mine('clinic_website_booking_requests', 'phone'),
    ]);
    return {
      customer: { name: customer.name, phone: phone ?? null, email: customer.email ?? null },
      orders: orders.map((o) => ({ reference: o.reference, totalSar: o.totalSar, status: o.status, createdAt: o.createdAt })),
      requests: requests.map((r) => ({ reference: r.reference, status: r.status, createdAt: r.createdAt })),
    };
  }

  async logout(token: string | undefined) {
    if (!token) return;
    const db = await this.mongo.getDatabase();
    await db.collection<Row>('clinic_customer_sessions').deleteOne({ _id: sha(token) });
  }
}
