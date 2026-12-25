import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import { ConfigService } from '../../config/config.service';
import { SmtpEmailService } from '../../email/smtp-email.service';
import { PlatformMongoClientManager } from '../../platform-mongo/platform-mongo.client.manager';
import type { PlatformLoginUserRecord } from '../../persistence/platform-persistence.ports';
import { AuthenticationError } from '../errors/auth.errors';
import { digest, records, revokeSessions } from '../security/credential-state';

const random = () => randomBytes(24).toString('base64url');
const invalid = () =>
  new AuthenticationError('AUTH_MFA_INVALID', 'رمز المصادقة غير صالح أو مستخدم. انتظر رمزًا جديدًا.');
const stale = () => new AuthenticationError('AUTH_MFA_LOGIN', 'سجّل الدخول مجددًا لتأكيد هويتك.');
export type FactorInput = { factorCode?: string; setupId?: string };

@Injectable()
export class SecondFactorService {
  constructor(
    private readonly mongo: PlatformMongoClientManager,
    private readonly config: ConfigService,
    private readonly mail: SmtpEmailService,
  ) {}

  // Only confirmed, customer-only identities are exempt. Re-evaluate on each
  // request so promoting an existing customer cannot promote their old session.
  private async required(userId: string) {
    const db = await this.mongo.getDatabase();
    const [customer, role, membership, employee] = await Promise.all([
      records(db, 'customer_accounts').findOne({ userId }, { projection: { email: 1 } }),
      records(db, 'platform_user_roles').findOne({ userId }),
      records(db, 'tenant_memberships').findOne({ platformUserId: userId }),
      records(db, 'company_records').findOne({ kind: 'employees', 'data.userId': userId }),
    ]);
    if (!customer) return true;
    if (
      !(await records(db, 'platform_users').findOne({
        _id: userId,
        email: customer.email,
        verifiedEmail: customer.email,
      }))
    )
      throw new AuthenticationError(
        'AUTH_VERIFY_EMAIL',
        'لتأكيد بريدك وتعيين كلمة مرور جديدة استخدم رابط استعادة الحساب.',
      );
    return Boolean(role || membership || employee);
  }
  private authenticator(userId: string, salt: string) {
    if (this.config.jwtAccessSecret.length < 32)
      throw new ServiceUnavailableException('MFA key is not configured');
    // Domain-separated PRF: the database alone cannot reproduce a TOTP key.
    const bytes = createHmac('sha256', this.config.jwtAccessSecret)
      .update(`thanarah:totp:v1:${userId}:${salt}`)
      .digest('hex')
      .slice(0, 40);
    return new TOTP({ secret: Secret.fromHex(bytes), digits: 6, period: 30 });
  }
  private async bootstrap(record: PlatformLoginUserRecord): Promise<never> {
    const db = await this.mongo.getDatabase();
    const grants = records(db, 'factor_grants');
    const _id = record.id;
    const now = Date.now();
    const old = await grants.findOne({ _id });
    if (
      old &&
      old.expiresAt > new Date() &&
      old.version === record.tokenVersion &&
      record.email.endsWith('@clinic.thanarah.sa')
    )
      throw new AuthenticationError(
        'AUTH_MFA_SETUP',
        'أدخل رمز الإعداد الذي تسلمته من مسؤول التشغيل.',
      );
    if (!old || old.sentAt < now - 60000 || old.version !== record.tokenVersion) {
      if (record.email.endsWith('@clinic.thanarah.sa'))
        throw new ForbiddenException({
          code: 'AUTH_MFA_OPERATOR',
          message: 'اطلب رمز إعداد تطبيق المصادقة من مسؤول التشغيل بعد تأكيد هويتك.',
        });
      const grant = random();
      const doc = {
        _id,
        hash: digest(grant),
        email: record.email,
        version: record.tokenVersion,
        sentAt: now,
        expiresAt: new Date(now + 600000),
      };
      const result = await grants.replaceOne({ _id, hash: old?.hash ?? null }, doc, {
        upsert: !old,
      });
      if (result.modifiedCount || result.upsertedCount) {
        try {
          await this.mail.sendSecurityMessage(
            record.email,
            'ثنارة — إعداد تطبيق المصادقة',
            `رمز الإعداد صالح لمدة عشر دقائق. أدخله بنفسك فقط عند تسجيل الدخول. لا تشاركه مع أحد.\n${grant}`,
          );
        } catch (error) {
          await grants.deleteOne({ _id, hash: doc.hash });
          throw error;
        }
      }
    }
    throw new AuthenticationError('AUTH_MFA_SETUP', 'أدخل رمز إعداد المصادقة المرسل إلى بريدك.');
  }
  // Password checked by AuthenticationService. A recovery grant can only
  // stage a replacement, never issue a password-only session or remove MFA.
  async prepare(record: PlatformLoginUserRecord, grant: string) {
    if (typeof grant !== 'string' || grant.length > 128) throw invalid();
    const db = await this.mongo.getDatabase();
    const _id = record.id;
    const setupId = random(),
      salt = random();
    const secret = this.authenticator(_id, salt).secret.base32;
    const codes = Array.from({ length: 8 }, () => randomBytes(16).toString('hex'));
    const ok = await this.mongo.withTransaction(async (session) => {
      const factor = await records(db, 'auth_factors').findOne({ _id }, { session });
      const hash = digest(grant);
      let confirmedEmail: string | undefined;
      if (factor) {
        const consumed = await db
          .collection<{ _id: string; recovery: string[] }>('auth_factors')
          .updateOne({ _id, recovery: hash }, { $pull: { recovery: hash } }, { session });
        if (!consumed.modifiedCount) return false;
      } else {
        const issued = await records(db, 'factor_grants').findOneAndDelete(
          { _id, hash, version: record.tokenVersion, expiresAt: { $gt: new Date() } },
          { session },
        );
        if (!issued || (issued.email && issued.email !== record.email)) return false;
        confirmedEmail = issued.email;
      }
      await records(db, 'factor_pending').replaceOne(
        { _id },
        {
          _id,
          version: record.tokenVersion,
          previous: factor?.salt ?? null,
          confirmedEmail,
          salt,
          setup: digest(setupId),
          recovery: codes.map(digest),
          expiresAt: new Date(Date.now() + 600000),
        },
        { upsert: true, session },
      );
      return true;
    });
    if (!ok) throw invalid();
    return { setupId, secret, codes };
  }
  private async check(userId: string, version: number, input: FactorInput) {
    const db = await this.mongo.getDatabase();
    const _id = userId;
    const pending = records(db, 'factor_pending');
    const factors = records(db, 'auth_factors');
    const setup = typeof input.setupId === 'string' ? digest(input.setupId) : null;
    const source = setup ? pending : factors;
    const filter = setup ? { _id, setup, version, expiresAt: { $gt: new Date() } } : { _id };
    const now = Date.now();
    // Serialize guesses across all sessions and instances before checking TOTP.
    const attempt = await source.findOneAndUpdate(
      {
        ...filter,
        $or: [
          { tries: { $lt: 5 } },
          { tries: { $exists: false } },
          { since: { $lte: now - 300000 } },
        ],
      },
      [
        {
          $set: {
            tries: { $cond: [{ $gt: ['$since', now - 300000] }, { $add: ['$tries', 1] }, 1] },
            since: { $cond: [{ $gt: ['$since', now - 300000] }, '$since', now] },
          },
        },
      ],
      { returnDocument: 'after' },
    );
    if (!attempt || typeof input.factorCode !== 'string' || !/^\d{6}$/u.test(input.factorCode))
      throw invalid();
    const delta = this.authenticator(userId, attempt.salt).validate({
      token: input.factorCode,
      timestamp: now,
      window: 1,
    });
    if (delta === null) throw invalid();
    const counter = Math.floor(now / 30000) + delta;
    if (!setup) {
      const accepted = await factors.updateOne(
        { _id, salt: attempt.salt, last: { $lt: counter } },
        { $set: { last: counter, tries: 0 } },
      );
      if (!accepted.modifiedCount) throw invalid();
      return version;
    }
    const saved = await this.mongo.withTransaction(async (session) => {
      const staged = await pending.findOneAndDelete(
        { ...filter, expiresAt: { $gt: new Date() } },
        { session },
      );
      if (!staged) return false;
      const previous = await factors.findOne({ _id }, { session });
      if ((previous?.salt ?? null) !== staged.previous) return false;
      const user = await records(db, 'platform_users').updateOne(
        {
          _id,
          tokenVersion: version,
          status: 'ACTIVE',
          ...(staged.confirmedEmail ? { email: staged.confirmedEmail } : {}),
        },
        {
          $inc: { tokenVersion: 1 },
          $set: {
            updatedAt: new Date(),
            ...(staged.confirmedEmail ? { verifiedEmail: staged.confirmedEmail } : {}),
          },
        },
        { session },
      );
      if (!user.matchedCount) return false;
      await factors.replaceOne(
        { _id },
        { _id, salt: staged.salt, recovery: staged.recovery, last: counter, tries: 0 },
        { upsert: true, session },
      );
      await revokeSessions(db, session, userId, 'FACTOR_CHANGED');
      return true;
    });
    if (!saved) throw invalid();
    return version + 1;
  }
  async login(record: PlatformLoginUserRecord, input: FactorInput) {
    const db = await this.mongo.getDatabase();
    const enrolled = await records(db, 'auth_factors').findOne({ _id: record.id });
    if (!(await this.required(record.id)) && !enrolled)
      return { version: record.tokenVersion, at: null };
    if (!input.setupId && !enrolled) return this.bootstrap(record);
    if (!input.factorCode)
      throw new AuthenticationError(
        'AUTH_MFA_REQUIRED',
        'أدخل رمز تطبيق المصادقة أو رمز الاسترداد.',
      );
    const version = await this.check(record.id, record.tokenVersion, input);
    return { version, at: new Date() };
  }
  async bind(
    userId: string,
    sessionId: string,
    proof: { version: number; at: Date | null },
    expiresAt: Date,
  ) {
    const db = await this.mongo.getDatabase();
    await records(db, 'session_assurance').insertOne({
      _id: sessionId,
      userId,
      ...proof,
      expiresAt,
    });
  }
  async assert(userId: string, sessionId: string, version: number, write: boolean) {
    const db = await this.mongo.getDatabase();
    const proof = await records(db, 'session_assurance').findOne({
      _id: sessionId,
      userId,
      version,
    });
    if (!proof) throw stale();
    if (!(proof.at instanceof Date)) {
      if (await this.required(userId)) throw stale();
      return;
    }
    if (write && proof.at.getTime() < Date.now() - 900000)
      throw new ForbiddenException({
        code: 'AUTH_MFA_FRESH',
        message: 'أكّد الإجراء برمز حديث من تطبيق المصادقة.',
      });
  }
  async stepUp(userId: string, sessionId: string, version: number, code: string) {
    await this.check(userId, version, { factorCode: code });
    const db = await this.mongo.getDatabase();
    const updated = await records(db, 'session_assurance').updateOne(
      { _id: sessionId, userId, version },
      { $set: { at: new Date() } },
    );
    if (!updated.matchedCount) throw stale();
    return { verified: true };
  }
}
