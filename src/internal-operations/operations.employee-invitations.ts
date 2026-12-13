import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { ClientSession, Db, Document } from 'mongodb';
import { PasswordHasherService } from '../auth/security/password-hasher.service';
import { PasswordPolicyService } from '../auth/security/password-policy.service';
import { TokenGeneratorService } from '../auth/security/token-generator.service';
import { TokenHasherService } from '../auth/security/token-hasher.service';
import { documentTimestamps, platformUserSchema } from '../platform-mongo/platform-mongo.models';
import { OperationsError, fail } from './operations.errors';
import { BUILTIN_ROLES, type OpsRecord } from './operations.model';
import { OperationsStore } from './operations.store';
import { z } from 'zod';

const uuid = z.string().uuid();
const emailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
const inviteSchema = z
  .object({
    _id: uuid,
    employeeId: uuid,
    userId: uuid,
    email: emailSchema,
    tokenHash: z.string().regex(/^[a-f0-9]{64}$/iu),
    status: z.enum(['PENDING', 'ACCEPTED']),
    createdBy: uuid,
    createdAt: z.date(),
    updatedAt: z.date(),
    expiresAt: z.date(),
    acceptedAt: z.date().nullable(),
  })
  .strict();
type EmployeeInvite = z.infer<typeof inviteSchema>;
type Stored = Document & { _id: string };

const INVITE_TTL_MS = 48 * 60 * 60 * 1000;
const INVALID_INVITE_CODE = 'COMPANY_EMPLOYEE_INVITE_INVALID';
const INVALID_INVITE_MESSAGE =
  'رابط الدعوة غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا من مسؤول الشركة.';

@Injectable()
export class OperationsEmployeeInvitations {
  constructor(
    private readonly store: OperationsStore,
    private readonly passwords: PasswordHasherService,
    private readonly passwordPolicy: PasswordPolicyService,
    private readonly tokens: TokenGeneratorService,
    private readonly tokenHasher: TokenHasherService,
  ) {}

  async issue(
    actorUserId: string,
    employeeIdInput: string,
    emailInput: string,
  ): Promise<{ email: string; employeeName: string; setupToken: string; expiresAt: Date }> {
    const employeeId = uuid.safeParse(employeeIdInput);
    const email = emailSchema.safeParse(emailInput);
    if (!employeeId.success || !email.success)
      fail('COMPANY_INPUT_INVALID', 'تحقق من معرّف الموظف والبريد الإلكتروني.', 400);

    await this.store.read(actorUserId, 'access.manage', async () => undefined);
    const setupToken = this.tokens.generateOneTimeToken();
    const tokenHash = this.tokenHasher.hash(setupToken);
    const dummyPasswordHash = await this.passwords.hash(this.tokens.generateRefreshToken());
    const now = new Date();
    const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
    const inviteId = randomUUID();
    const auditId = randomUUID();

    return this.store.manager.withTransaction(async (session) => {
      const db = await this.store.manager.getDatabase();
      await db
        .collection<Stored>('company_control')
        .updateOne({ _id: 'company' }, { $inc: { revision: 1 } }, { upsert: true, session });
      const actor = await this.store.context(db, actorUserId, session);
      this.store.require(actor, 'access.manage');

      const rawEmployee = await this.store
        .collection(db)
        .findOne({ _id: employeeId.data, kind: 'employees' }, { session });
      if (!rawEmployee) fail('COMPANY_EMPLOYEE_NOT_FOUND', 'ملف الموظف غير موجود.', 404);
      const employee = this.store.parse(rawEmployee) as OpsRecord<'employees'>;
      if (employee.data.status !== 'ACTIVE')
        fail('COMPANY_EMPLOYEE_UNAVAILABLE', 'يجب أن يكون ملف الموظف نشطًا لإصدار دعوة.');
      if (employee.data.userId)
        fail('COMPANY_EMPLOYEE_ALREADY_LINKED', 'هذا الموظف مرتبط بحساب بالفعل.');
      if (!employee.data.roleIds.length)
        fail('COMPANY_EMPLOYEE_ROLE_REQUIRED', 'عيّن دورًا للشركة قبل دعوة الموظف.');
      await this.assertActiveRoles(db, session, employee);

      const invites = db.collection<EmployeeInvite>('company_employee_invites');
      const previous = await invites.findOne(
        { employeeId: employee._id, status: 'PENDING' },
        { session },
      );
      const userFilter = {
        email: email.data,
        ...(previous ? { _id: { $ne: previous.userId } } : {}),
      };
      const existingEmail = await db
        .collection<Stored>('platform_users')
        .findOne(userFilter, { session, collation: { locale: 'en', strength: 1 } });
      if (existingEmail)
        fail('COMPANY_EMPLOYEE_EMAIL_TAKEN', 'يوجد حساب بهذا البريد؛ اربطه بدل إنشاء حساب جديد.');

      let userId: string;
      if (previous) {
        const parsedPrevious = inviteSchema.safeParse(previous);
        if (!parsedPrevious.success)
          fail('COMPANY_DATA_INVALID', 'تعذر التحقق من الدعوة الحالية.', 503);
        userId = parsedPrevious.data.userId;
        const user = await db
          .collection<Stored>('platform_users')
          .findOne({ _id: userId, status: 'INACTIVE' }, { session });
        if (!user) fail('COMPANY_INVITATION_STATE_INVALID', 'تعذر إعادة إصدار دعوة الموظف.');
        if (await db.collection('platform_user_roles').countDocuments({ userId }, { session }))
          fail('COMPANY_INVITATION_STATE_INVALID', 'حساب الدعوة لا يجوز أن يحمل أدوارًا للمنصة.');
        let updatedUser;
        try {
          updatedUser = await db.collection<Stored>('platform_users').updateOne(
            { _id: userId, status: 'INACTIVE' },
            {
              $set: {
                email: email.data,
                fullName: employee.data.name,
                passwordHash: dummyPasswordHash,
                updatedAt: now,
              },
            },
            { session },
          );
        } catch (error) {
          if (this.isDuplicateKey(error))
            fail(
              'COMPANY_EMPLOYEE_EMAIL_TAKEN',
              'يوجد حساب بهذا البريد؛ اربطه بدل إنشاء حساب جديد.',
            );
          throw error;
        }
        if (updatedUser.modifiedCount !== 1)
          fail('COMPANY_INVITATION_STATE_INVALID', 'تعذر إعادة إصدار دعوة الموظف.');
        const updatedInvite = await invites.updateOne(
          { _id: parsedPrevious.data._id, status: 'PENDING' },
          {
            $set: {
              email: email.data,
              tokenHash,
              createdBy: actorUserId,
              updatedAt: now,
              expiresAt,
              acceptedAt: null,
            },
          },
          { session },
        );
        if (updatedInvite.modifiedCount !== 1)
          fail('COMPANY_INVITATION_STATE_INVALID', 'تعذر إعادة إصدار دعوة الموظف.');
      } else {
        userId = randomUUID();
        const user = platformUserSchema.parse({
          _id: userId,
          ...documentTimestamps(now),
          schemaVersion: 1,
          email: email.data,
          fullName: employee.data.name,
          passwordHash: dummyPasswordHash,
          status: 'INACTIVE',
          tokenVersion: 0,
          failedLoginAttempts: 0,
          lockedUntil: null,
        });
        try {
          await db.collection<Stored>('platform_users').insertOne(user, { session });
        } catch (error) {
          if (this.isDuplicateKey(error))
            fail(
              'COMPANY_EMPLOYEE_EMAIL_TAKEN',
              'يوجد حساب بهذا البريد؛ اربطه بدل إنشاء حساب جديد.',
            );
          throw error;
        }
        const invite = inviteSchema.parse({
          _id: inviteId,
          employeeId: employee._id,
          userId,
          email: email.data,
          tokenHash,
          status: 'PENDING',
          createdBy: actorUserId,
          createdAt: now,
          updatedAt: now,
          expiresAt,
          acceptedAt: null,
        });
        await invites.insertOne(invite, { session });
      }

      await db.collection<Stored>('company_audit').insertOne(
        {
          _id: auditId,
          actorUserId,
          action: previous ? 'employee.invitation.reissued' : 'employee.invitation.issued',
          resource: 'employees',
          recordId: employee._id,
          at: now,
          fromVersion: employee.version,
          toVersion: employee.version,
        },
        { session },
      );
      return {
        email: email.data,
        employeeName: employee.data.name,
        setupToken,
        expiresAt,
      };
    });
  }

  async accept(tokenInput: string, password: string): Promise<{ accepted: true; email: string }> {
    const token = z.string().min(32).max(128).safeParse(tokenInput);
    if (!token.success) throw this.invalidInvite();
    this.passwordPolicy.validate(password);
    const tokenHash = this.tokenHasher.hash(token.data);
    const passwordHash = await this.passwords.hash(password);
    const now = new Date();
    const auditId = randomUUID();

    return this.store.manager.withTransaction(async (session) => {
      const db = await this.store.manager.getDatabase();
      const invites = db.collection<EmployeeInvite>('company_employee_invites');
      const rawInvite = await invites.findOne({ tokenHash }, { session });
      const parsedInvite = inviteSchema.safeParse(rawInvite);
      if (
        !parsedInvite.success ||
        parsedInvite.data.status !== 'PENDING' ||
        parsedInvite.data.expiresAt <= now
      ) {
        throw this.invalidInvite();
      }
      const invite = parsedInvite.data;

      await db
        .collection<Stored>('company_control')
        .updateOne({ _id: 'company' }, { $inc: { revision: 1 } }, { upsert: true, session });
      const rawEmployee = await this.store
        .collection(db)
        .findOne({ _id: invite.employeeId, kind: 'employees' }, { session });
      const parsedEmployee = rawEmployee && this.store.parse(rawEmployee);
      if (!parsedEmployee || parsedEmployee.kind !== 'employees') throw this.invalidInvite();
      const employee = parsedEmployee as OpsRecord<'employees'>;
      if (
        employee.data.status !== 'ACTIVE' ||
        employee.data.userId !== null ||
        !employee.data.roleIds.length
      ) {
        throw this.invalidInvite();
      }
      await this.assertActiveRoles(db, session, employee, true);

      const rawUser = await db
        .collection<Stored>('platform_users')
        .findOne({ _id: invite.userId, status: 'INACTIVE' }, { session });
      const parsedUser = platformUserSchema.safeParse(rawUser);
      if (!parsedUser.success || parsedUser.data.email !== invite.email) throw this.invalidInvite();
      if (
        await db
          .collection('platform_user_roles')
          .countDocuments({ userId: invite.userId }, { session })
      )
        throw this.invalidInvite();
      const linkedElsewhere = await this.store.collection(db).findOne(
        {
          kind: 'employees',
          'data.userId': invite.userId,
          _id: { $ne: invite.employeeId },
        },
        { session },
      );
      if (linkedElsewhere) throw this.invalidInvite();

      const activated = await db.collection<Stored>('platform_users').updateOne(
        { _id: invite.userId, status: 'INACTIVE', tokenVersion: parsedUser.data.tokenVersion },
        {
          $set: {
            passwordHash,
            status: 'ACTIVE',
            tokenVersion: parsedUser.data.tokenVersion + 1,
            failedLoginAttempts: 0,
            lockedUntil: null,
            updatedAt: now,
          },
        },
        { session },
      );
      if (activated.modifiedCount !== 1) throw this.invalidInvite();
      const linked = await this.store.collection(db).updateOne(
        {
          _id: invite.employeeId,
          kind: 'employees',
          version: employee.version,
          'data.status': 'ACTIVE',
          'data.userId': null,
        },
        {
          $set: { 'data.userId': invite.userId, updatedAt: now },
          $inc: { version: 1 },
        },
        { session },
      );
      if (linked.modifiedCount !== 1) throw this.invalidInvite();
      const consumed = await invites.updateOne(
        { _id: invite._id, status: 'PENDING', expiresAt: { $gt: now } },
        { $set: { status: 'ACCEPTED', acceptedAt: now, updatedAt: now } },
        { session },
      );
      if (consumed.modifiedCount !== 1) throw this.invalidInvite();
      await db.collection<Stored>('company_audit').insertOne(
        {
          _id: auditId,
          actorUserId: invite.userId,
          action: 'employee.invitation.accepted',
          resource: 'employees',
          recordId: employee._id,
          at: now,
          fromVersion: employee.version,
          toVersion: employee.version + 1,
        },
        { session },
      );
      return { accepted: true as const, email: invite.email };
    });
  }

  private async assertActiveRoles(
    db: Db,
    session: ClientSession,
    employee: OpsRecord<'employees'>,
    hideInvalidAsInviteFailure = false,
  ): Promise<void> {
    for (const roleId of employee.data.roleIds) {
      if (BUILTIN_ROLES[roleId]) continue;
      const rawRole = await this.store
        .collection(db)
        .findOne({ _id: roleId, kind: 'roles', 'data.status': 'ACTIVE' }, { session });
      if (!rawRole) {
        if (hideInvalidAsInviteFailure) throw this.invalidInvite();
        fail('COMPANY_EMPLOYEE_ROLE_INACTIVE', 'تأكد من أن جميع أدوار الموظف نشطة.');
      }
      const role = this.store.parse(rawRole) as OpsRecord<'roles'>;
      if (role.data.status !== 'ACTIVE') {
        if (hideInvalidAsInviteFailure) throw this.invalidInvite();
        fail('COMPANY_EMPLOYEE_ROLE_INACTIVE', 'تأكد من أن جميع أدوار الموظف نشطة.');
      }
    }
  }

  private invalidInvite(): OperationsError {
    return new OperationsError(INVALID_INVITE_CODE, 400, INVALID_INVITE_MESSAGE);
  }

  private isDuplicateKey(error: unknown): boolean {
    return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 11000);
  }
}
