import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { MongoServerError } from 'mongodb';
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
  })
  .strict();
const inquiryActionSchema = z
  .object({
    operationId: id,
    version: z.number().int().positive(),
    action: z.enum(['claim', 'assign', 'close', 'reopen']),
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

  async create(input: unknown): Promise<{ reference: string; receivedAt: string }> {
    const checked = inquiryInputSchema.safeParse(input);
    if (!checked.success)
      throw new BadRequestException({
        code: 'INQUIRY_INPUT_INVALID',
        message: 'تحقق من الحقول والموافقة، ولا تضع بيانات مرضى في الاستفسار.',
      });
    const { operationId } = checked.data;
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
    } catch {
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

  async list(userId: string): Promise<{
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
    // Customer readers see only leads assigned to them. Reviewers may also see
    // the unassigned queue; company-wide managers can see the whole inbox.
    return this.store.company.read(userId, undefined, async (work) => {
      if (
        work.actor.isRoot ||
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
      const scope: Record<string, unknown> = work.actor.permissions.includes('customers.manage_all')
        ? {}
        : work.actor.permissions.includes('customers.review')
          ? {
              $or: [{ managerId: work.actor.employeeId ?? '__none__' }, { managerId: null }],
            }
          : { managerId: work.actor.employeeId ?? '__none__' };
      const rows = await work.db
        .collection('customer_inquiries')
        .find(scope, { session: work.session })
        .sort({ updatedAt: -1, createdAt: -1, _id: -1 })
        .limit(50)
        .toArray();
      return {
        items: rows.map((row) => {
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
    const permission: Permission =
      data.action === 'claim'
        ? 'customers.review'
        : data.action === 'assign' || data.action === 'reopen'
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
        if (work.actor.isRoot)
          fail(
            'COMPANY_PERMISSION_DENIED',
            'استفسارات العملاء ليست ضمن صلاحيات إدارة المنصة.',
            403,
          );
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
