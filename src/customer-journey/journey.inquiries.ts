import { reserve, validProof, dayMs } from '../common/public-resource-limits';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { MongoServerError, type Db } from 'mongodb';
import { z } from 'zod';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import { JourneyStore, parse, stored, type Row } from './journey.store';
import { id, packageCode } from './journey.model';
import { fail } from '../internal-operations/operations.errors';
import type { Permission } from '../internal-operations/operations.model';

/** Business inquiries only. No patient records, authentication, or provider side effects. */
export const inquiryInputSchema = z
  .object({
    operationId: id,
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254).toLowerCase(),
    organization: z.string().trim().min(2).max(191),
    phone: z
      .string()
      .regex(/^\+[1-9]\d{7,14}$/u)
      .optional(),
    topic: z.enum([
      'general',
      'clinic',
      'website',
      'integrations',
      'ai',
      'communications',
      'technical',
    ]),
    packageCode: packageCode.optional(),
    message: z.string().trim().min(10).max(3000),
    consent: z.literal(true),
    website: z.literal(''),
    locale: z.enum(['ar', 'en']),
  })
  .strict();

const inquiryPayloadSchema = inquiryInputSchema.omit({ operationId: true, website: true });
const inquiryRecordSchema = z
  .object({
    _id: id,
    reference: z.string(),
    fingerprint: z.string(),
    payload: inquiryPayloadSchema,
    status: z.enum(['NEW', 'CLAIMED', 'CLOSED']).default('NEW'),
    managerId: id.nullable().default(null),
    version: z.number().int().positive().default(1),
    reason: z.string().max(500).nullable().default(null),
    assignedAt: z.date().nullable().default(null),
    closedAt: z.date().nullable().default(null),
    createdAt: z.date(),
    updatedAt: z.date().optional(),
    spamExpiresAt: z.date().optional(),
  })
  .strict();
const inquiryActionSchema = z
  .object({
    operationId: id,
    version: z.number().int().positive(),
    action: z.enum(['claim', 'assign', 'close', 'reopen', 'spam']),
    reason: z.string().trim().min(3).max(500),
    managerId: id.nullable().optional(),
  })
  .strict();

function unavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: 'INQUIRY_STORAGE_UNAVAILABLE',
    message: 'تعذر تأكيد حفظ الاستفسار. احتفظ بالطلب وأعد المحاولة بنفس المرجع.',
  });
}

@Injectable()
export class JourneyInquiries {
  constructor(
    readonly manager: PlatformMongoClientManager,
    readonly store: JourneyStore,
  ) {}

  private inboxIndexes?: Promise<string[]>;
  private async ensureInboxIndexes(db: Db): Promise<void> {
    this.inboxIndexes ??= db
      .collection('customer_inquiries')
      .createIndexes([
        { key: { createdAt: -1, _id: -1 } },
        { key: { status: 1, createdAt: -1, _id: -1 } },
        { key: { spamExpiresAt: 1 }, expireAfterSeconds: 0 },
      ])
      .catch((error) => {
        this.inboxIndexes = undefined;
        throw error;
      });
    await this.inboxIndexes;
  }
  async create(
    input: unknown,
    visitor?: { ip: string | null; proof?: string },
  ): Promise<{ reference: string; receivedAt: string }> {
    const checked = inquiryInputSchema.safeParse(input);
    if (!checked.success)
      throw new BadRequestException({
        code: 'INQUIRY_INPUT_INVALID',
        message: 'تحقق من الحقول والموافقة، ولا تضع بيانات مرضى في الاستفسار.',
      });
    const { operationId } = checked.data;
    if (visitor && !validProof(`inquiry:${operationId}`, visitor.proof))
      throw new BadRequestException({
        code: 'INQUIRY_PROOF_INVALID',
        message: 'تعذر التحقق من الطلب. تحقق من ساعة الجهاز وأعد المحاولة.',
      });
    const payload = inquiryPayloadSchema.strip().parse(checked.data);
    const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    const candidate = {
      _id: operationId,
      reference: `TH-${operationId.toUpperCase()}`,
      fingerprint,
      payload,
      status: 'NEW' as const,
      managerId: null,
      version: 1,
      reason: null,
      assignedAt: null,
      closedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    let raw: unknown;
    try {
      const db = await this.manager.getDatabase();
      // MongoDB's built-in unique _id index gives atomic deduplication, including
      // after an uncertain write. No startup migration or secondary database.
      const inquiries = db.collection<{ _id: string }>('customer_inquiries');
      if (visitor) {
        raw = await inquiries.findOne({ _id: operationId });
        if (!raw) {
          if (
            (visitor.ip && !(await reserve(db, `inquiry:ip:${visitor.ip}`, 15))) ||
            !(await reserve(db, `inquiry:email:${payload.email}`, 5)) ||
            !(await reserve(db, 'inquiry:global', 1000))
          )
            throw new HttpException(
              { code: 'INQUIRY_DAILY_LIMIT', message: 'تم بلوغ الحد اليومي للاستفسارات.' },
              429,
            );
          await this.ensureInboxIndexes(db);
        }
      }
      if (!raw)
        try {
          raw = await inquiries.findOneAndUpdate(
            { _id: operationId },
            { $setOnInsert: candidate },
            { upsert: true, returnDocument: 'after', writeConcern: { w: 'majority' } },
          );
        } catch (error) {
          if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
          raw = await inquiries.findOne({ _id: operationId });
        }
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw unavailable();
    }
    const stored = inquiryRecordSchema.safeParse(raw);
    if (!stored.success) throw unavailable();
    if (stored.data.fingerprint !== fingerprint)
      throw new ConflictException({
        code: 'INQUIRY_REFERENCE_CONFLICT',
        message: 'استُخدم مرجع الاستفسار لبيانات مختلفة. لا تعدل طلبًا لم تتأكد نتيجته.',
      });
    return {
      reference: stored.data.reference,
      receivedAt: stored.data.createdAt.toISOString(),
    };
  }

  async list(
    userId: string,
    query: unknown = {},
  ): Promise<{
    nextCursor: string | null;
    items: Array<
      z.infer<typeof inquiryPayloadSchema> & {
        id: string;
        reference: string;
        receivedAt: string;
        status: 'NEW' | 'CLAIMED' | 'CLOSED';
        managerId: string | null;
        version: number;
        reason: string | null;
      }
    >;
    limit: number;
  }> {
    const options = parse(
      z
        .object({
          status: z.enum(['NEW', 'CLAIMED', 'CLOSED']).optional(),
          cursor: z.string().max(64).optional(),
        })
        .strict(),
      query,
    );
    const filters: Record<string, unknown>[] = [];
    if (options.status)
      filters.push(
        options.status === 'NEW'
          ? { $or: [{ status: 'NEW' }, { status: { $exists: false } }] }
          : { status: options.status },
      );
    if (options.cursor !== undefined) {
      const [stamp, key] = parse(
        z.tuple([z.string().regex(/^\d{1,13}$/u), id]),
        options.cursor.split(':'),
      );
      const createdAt = new Date(Number(stamp));
      filters.push({ $or: [{ createdAt: { $lt: createdAt } }, { createdAt, _id: { $lt: key } }] });
    }
    // Customer readers see only leads assigned to them. Reviewers may also see
    // the unassigned queue; company-wide managers can see the whole inbox.
    return this.store.company.read(userId, undefined, async (work) => {
      if (
        !work.actor.isRoot &&
        !work.actor.permissions.some((permission) =>
          [
            'customers.read',
            'customers.manage',
            'customers.review',
            'customers.manage_all',
          ].includes(permission),
        )
      )
        fail('COMPANY_PERMISSION_DENIED', 'لا تملك صلاحية الاطلاع على استفسارات العملاء.', 403);
      const scope: Record<string, unknown> =
        work.actor.isRoot || work.actor.permissions.includes('customers.manage_all')
          ? {}
          : work.actor.permissions.includes('customers.review')
            ? {
                $or: [{ managerId: work.actor.employeeId ?? '__none__' }, { managerId: null }],
              }
            : { managerId: work.actor.employeeId ?? '__none__' };
      const rows = await work.db
        .collection('customer_inquiries')
        .find(filters.length ? { $and: [scope, ...filters] } : scope, { session: work.session })
        .sort({ createdAt: -1, _id: -1 })
        .limit(51)
        .toArray();
      return {
        nextCursor: rows.length > 50 ? `${rows[49].createdAt.getTime()}:${rows[49]._id}` : null,
        items: rows.slice(0, 50).map((row) => {
          const record = stored(inquiryRecordSchema, row);
          return {
            ...record.payload,
            id: record._id,
            reference: record.reference,
            receivedAt: record.createdAt.toISOString(),
            status: record.status,
            managerId: record.managerId,
            version: record.version,
            reason: record.reason,
          };
        }),
        limit: 50,
      };
    });
  }

  async action(userId: string, inquiryId: string, input: unknown) {
    const data = parse(inquiryActionSchema, input);
    if (data.action === 'spam') {
      await this.store.company.read(userId, 'customers.manage_all', async (work) =>
        this.ensureInboxIndexes(work.db),
      );
    }
    const permission: Permission =
      data.action === 'claim'
        ? 'customers.review'
        : data.action === 'assign' || data.action === 'reopen' || data.action === 'spam'
          ? 'customers.manage_all'
          : await this.store.company.read(userId, undefined, async (work) =>
              work.actor.permissions.includes('customers.manage_all')
                ? 'customers.manage_all'
                : work.actor.permissions.includes('customers.review')
                  ? 'customers.review'
                  : 'customers.manage',
            );
    return this.store.company.command(
      userId,
      data.operationId,
      `customer.inquiry.${data.action}`,
      { inquiryId, ...data },
      async (work) => {
        const raw = await work.db
          .collection<Row>('customer_inquiries')
          .findOne({ _id: inquiryId }, { session: work.session });
        if (!raw) fail('CUSTOMER_INQUIRY_NOT_FOUND', 'الاستفسار غير متاح.', 404);
        const current = stored(inquiryRecordSchema, raw);
        if (current.version !== data.version)
          fail('CUSTOMER_INQUIRY_VERSION_CONFLICT', 'تغير الاستفسار؛ حدّث القائمة ثم أعد المحاولة.');

        const reviewer = work.actor.permissions.includes('customers.review');
        const manager = work.actor.permissions.includes('customers.manage_all');
        const assignedToActor = Boolean(
          work.actor.employeeId && current.managerId === work.actor.employeeId,
        );
        let changes: Partial<z.infer<typeof inquiryRecordSchema>> = {
          reason: data.reason,
          updatedAt: new Date(),
        };
        if (data.action === 'claim') {
          if (
            !reviewer ||
            !work.actor.employeeId ||
            current.status !== 'NEW' ||
            current.managerId !== null
          )
            fail('CUSTOMER_INQUIRY_CLAIM_UNAVAILABLE', 'لم يعد الاستفسار متاحًا للاستلام.');
          changes = {
            ...changes,
            status: 'CLAIMED',
            managerId: work.actor.employeeId,
            assignedAt: new Date(),
            closedAt: null,
          };
        } else if (data.action === 'assign') {
          if (!manager || current.status === 'CLOSED' || !data.managerId)
            fail('CUSTOMER_INQUIRY_ASSIGNMENT_DENIED', 'تعيين الاستفسار يتطلب مديرًا نشطًا.', 403);
          const employee = await this.store.company.get(work, 'employees', data.managerId);
          if (employee.data.status !== 'ACTIVE' || !employee.data.userId)
            fail('CUSTOMER_MANAGER_UNAVAILABLE', 'اختر موظفًا نشطًا مرتبطًا بحساب دخول.');
          const target = await this.store.company.context(
            work.db,
            employee.data.userId,
            work.session,
          );
          if (
            !target.permissions.some((code) =>
              ['customers.manage', 'customers.review'].includes(code),
            )
          )
            fail(
              'CUSTOMER_MANAGER_UNAVAILABLE',
              'الموظف لا يملك صلاحية استقبال استفسارات العملاء.',
            );
          changes = {
            ...changes,
            status: 'CLAIMED',
            managerId: employee._id,
            assignedAt: new Date(),
            closedAt: null,
          };
        } else if (data.action === 'spam') {
          if (!manager || current.status !== 'NEW' || current.managerId !== null)
            fail('CUSTOMER_INQUIRY_SPAM_DENIED', 'لا يمكن تصنيف هذا الاستفسار كرسالة مزعجة.', 403);
          changes = {
            ...changes,
            status: 'CLOSED',
            closedAt: new Date(),
            spamExpiresAt: new Date(Date.now() + 30 * dayMs),
          };
        } else if (data.action === 'close') {
          if (
            (!manager && !assignedToActor) ||
            current.status !== 'CLAIMED' ||
            !work.actor.permissions.some((code) =>
              ['customers.manage', 'customers.review', 'customers.manage_all'].includes(code),
            )
          )
            fail('CUSTOMER_INQUIRY_CLOSE_DENIED', 'لا تملك صلاحية إغلاق هذا الاستفسار.', 403);
          changes = { ...changes, status: 'CLOSED', closedAt: new Date() };
        } else {
          if (!manager || current.status !== 'CLOSED')
            fail(
              'CUSTOMER_INQUIRY_REOPEN_DENIED',
              'إعادة فتح الاستفسار تتطلب إدارة جميع العملاء.',
              403,
            );
          changes = {
            ...changes,
            status: 'NEW',
            managerId: null,
            assignedAt: null,
            closedAt: null,
          };
        }
        const updated = inquiryRecordSchema.parse({
          ...current,
          ...changes,
          version: current.version + 1,
        });
        if (data.action === 'reopen') delete updated.spamExpiresAt;
        const versionFilter =
          typeof raw.version === 'number'
            ? { version: current.version }
            : { version: { $exists: false } };
        const result = await work.db
          .collection<Row>('customer_inquiries')
          .replaceOne({ _id: inquiryId, ...versionFilter }, updated, { session: work.session });
        if (result.matchedCount !== 1)
          fail('CUSTOMER_INQUIRY_VERSION_CONFLICT', 'تغير الاستفسار؛ حدّث القائمة ثم أعد المحاولة.');
        return {
          result: {
            id: updated._id,
            status: updated.status,
            managerId: updated.managerId,
            version: updated.version,
            reason: updated.reason,
            updatedAt: (updated.updatedAt ?? updated.createdAt).toISOString(),
          },
          recordId: inquiryId,
          resource: 'customer_inquiry',
          fromVersion: current.version,
          toVersion: updated.version,
        };
      },
      permission,
    );
  }
}
