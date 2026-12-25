import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Inject,
  Injectable,
  Post,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { revokeSessions } from '../auth/security/credential-state';
import { PasswordHasherService } from '../auth/security/password-hasher.service';
import { PasswordPolicyService } from '../auth/security/password-policy.service';
import { SmtpEmailService } from '../email/smtp-email.service';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import type { PlatformUserDocument } from '../platform-mongo/platform-mongo.models';

const verificationInput = z
  .object({
    token: z.string().regex(/^[a-f0-9-]{36}\.[a-f0-9]{64}$/u),
    password: z.string().trim().min(12).max(128),
    currentPassword: z.string().max(128).optional(),
  })
  .strict();
type Challenge = {
  _id: string;
  email: string;
  tokenVersion: number;
  digest: string;
  attempts: number;
  expiresAt: Date;
};
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const invalid = () => new BadRequestException('رابط التحقق غير صالح أو منتهي. اطلب دعوة جديدة.');

@Injectable()
export class MembershipEmailVerification {
  constructor(
    private readonly mongo: PlatformMongoClientManager,
    private readonly mail: SmtpEmailService,
    private readonly passwords: PasswordHasherService,
    private readonly policy: PasswordPolicyService,
  ) {}

  async issue(userId: string, email: string, tokenVersion: number) {
    const token = `${userId}.${randomBytes(32).toString('hex')}`;
    const db = await this.mongo.getDatabase();
    const challenges = db.collection<Challenge>('membership_email_challenges');
    const challenge = {
      _id: userId,
      digest: digest(token),
      attempts: 0,
      email,
      tokenVersion,
      expiresAt: new Date(Date.now() + 1800000),
    };
    await challenges.replaceOne({ _id: userId }, challenge, { upsert: true });
    try {
      await this.mail.sendMembershipVerification(email, token);
    } catch (error) {
      await challenges.deleteOne({ _id: userId, digest: challenge.digest });
      throw error;
    }
  }

  async confirm(input: unknown) {
    const parsed = verificationInput.safeParse(input);
    if (!parsed.success) throw invalid();
    const { token, password, currentPassword } = parsed.data;
    this.policy.validate(password);
    const db = await this.mongo.getDatabase();
    const challenges = db.collection<Challenge>('membership_email_challenges');
    const users = db.collection<PlatformUserDocument>('platform_users');
    const key = { _id: token.split('.')[0], digest: digest(token) };
    // Bound attempts on a valid link, including current-password checks for protected users.
    const challenge = await challenges.findOneAndUpdate(
      { ...key, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 } },
      { $inc: { attempts: 1 } },
    );
    if (!challenge) throw invalid();
    const identity = {
      _id: key._id,
      email: challenge.email,
      tokenVersion: challenge.tokenVersion,
      status: 'ACTIVE' as const,
      verifiedEmail: { $ne: challenge.email },
    };
    const user = await users.findOne(identity);
    if (!user) throw invalid();
    if (await this.passwords.verify(user.passwordHash, password)) {
      throw new BadRequestException('اختر كلمة مرور مختلفة عن السابقة.');
    }
    const authenticated =
      currentPassword && (await this.passwords.verify(user.passwordHash, currentPassword));
    const passwordHash = await this.passwords.hash(password);
    const userId = user._id;
    const result = await this.mongo.withTransaction(async (session) => {
      // Only unprivileged public registrations can be reclaimed by mailbox proof alone.
      // Never turn an invitation into a password reset for a privileged account.
      if (
        !authenticated &&
        (!(await db
          .collection('customer_accounts')
          .findOne({ userId, email: challenge.email }, { session })) ||
          (await db.collection('platform_user_roles').findOne({ userId }, { session })) ||
          (await db
            .collection('tenant_memberships')
            .findOne({ platformUserId: userId }, { session })) ||
          (await db
            .collection('company_records')
            .findOne({ kind: 'employees', 'data.userId': userId }, { session })))
      )
        return 'reauth';
      const now = new Date();
      const consumed = await challenges.deleteOne({ ...key, expiresAt: { $gt: now } }, { session });
      if (!consumed.deletedCount) return 'invalid';
      const updated = await users.updateOne(
        { ...identity, passwordHash: user.passwordHash },
        {
          $set: {
            verifiedEmail: challenge.email,
            mustChangePassword: false,
            passwordHash,
            updatedAt: now,
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
          $inc: { tokenVersion: 1 },
        },
        { session },
      );
      if (!updated.matchedCount) return 'invalid';
      await revokeSessions(db, session, userId, 'PASSWORD_CHANGED');
      await db.collection('clinic_standalone_credentials').updateMany(
        { userId },
        { $set: { mustChangePassword: false, passwordChangedAt: now.toISOString() } },
        { session },
      );
      return 'verified';
    });
    if (result === 'reauth')
      throw new BadRequestException('أدخل كلمة المرور الحالية الصحيحة لهذا الحساب المحمي.');
    if (result !== 'verified') throw invalid();
    return { verified: true };
  }
}

@Controller('v1/membership-email')
export class MembershipEmailController {
  constructor(
    @Inject(MembershipEmailVerification) private readonly verification: MembershipEmailVerification,
  ) {}

  @Post('confirm')
  @HttpCode(200)
  confirm(@Body() body: unknown) {
    return this.verification.confirm(body);
  }
}
