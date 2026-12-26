import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Document } from 'mongodb';
import { z } from 'zod';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import {
  ClinicWebsiteBookingRequestConflictError,
  ClinicWebsiteBookingRequestNotFoundError,
} from './clinic-website.errors';
import type { ClinicWebsiteBookingRequestStatus } from './clinic-website.dto';

const bookingRequestSchema = z
  .object({
    _id: z.string().uuid(),
    tenantId: z.string().uuid(),
    source: z.literal('WHATSAPP_AI').optional(),
    websiteSlug: z.string().min(1).max(60),
    reference: z.string().min(1).max(50),
    fullName: z.string().min(2).max(100),
    phone: z.string().regex(/^(?:\+?[1-9][0-9]{7,14}|0[0-9]{8,14})$/u),
    doctorId: z.string().uuid().nullable(),
    doctorName: z.string().max(120).nullable(),
    serviceId: z.string().uuid().nullable(),
    serviceName: z.string().max(120).nullable(),
    branchId: z.string().uuid().nullable().optional(),
    branchName: z.string().max(191).nullable().optional(),
    requestedDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/u)
      .nullable()
      .optional(),
    requestedStartsAt: z.date().nullable().optional(),
    requestedEndsAt: z.date().nullable().optional(),
    requestedTimeZone: z.string().max(64).nullable().optional(),
    requestedLocalStart: z
      .string()
      .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u)
      .nullable()
      .optional(),
    requestedLocalEnd: z
      .string()
      .regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/u)
      .nullable()
      .optional(),
    message: z.string().max(600).optional(),
    status: z.enum(['NEW', 'CONTACTED', 'CLOSED']),
    consentAt: z.date(),
    createdAt: z.date(),
    updatedAt: z.date(),
    expiresAt: z.date(),
    handledAt: z.date().nullable(),
    handledBy: z.string().uuid().nullable(),
  })
  .strict();

export type ClinicWebsiteBookingRequest = z.infer<typeof bookingRequestSchema>;

type BookingRequestRow = Document & ClinicWebsiteBookingRequest;

@Injectable()
export class ClinicWebsiteBookingStore {
  constructor(
    @Inject(PlatformMongoClientManager)
    private readonly mongo: PlatformMongoClientManager,
  ) {}

  async create(
    tenantId: string,
    websiteSlug: string,
    input: {
      source?: 'WHATSAPP_AI';
      message?: string;
      fullName: string;
      phone: string;
      doctorId: string | null;
      doctorName: string | null;
      serviceId: string | null;
      serviceName: string | null;
      branchId: string | null;
      branchName: string | null;
      requestedDate: string | null;
      requestedStartsAt: Date | null;
      requestedEndsAt: Date | null;
      requestedTimeZone: string | null;
      requestedLocalStart: string | null;
      requestedLocalEnd: string | null;
    },
  ): Promise<{ reference: string; receivedAt: Date }> {
    const now = new Date();
    const record = bookingRequestSchema.parse({
      _id: randomUUID(),
      tenantId,
      websiteSlug,
      reference: `CBR-${randomUUID().toUpperCase()}`,
      ...input,
      branchId: input.branchId,
      branchName: input.branchName,
      requestedDate: input.requestedDate,
      requestedStartsAt: input.requestedStartsAt,
      requestedEndsAt: input.requestedEndsAt,
      requestedTimeZone: input.requestedTimeZone,
      requestedLocalStart: input.requestedLocalStart,
      requestedLocalEnd: input.requestedLocalEnd,
      status: 'NEW',
      consentAt: now,
      createdAt: now,
      updatedAt: now,
      expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      handledAt: null,
      handledBy: null,
    });
    const db = await this.mongo.getDatabase();
    const requests = db.collection<BookingRequestRow>('clinic_website_booking_requests');
    if (record.source === 'WHATSAPP_AI') {
      await requests.createIndex(
        { tenantId: 1, phone: 1 },
        {
          unique: true,
          name: 'ux_open_whatsapp_request',
          partialFilterExpression: {
            source: 'WHATSAPP_AI',
            phone: { $type: 'string' },
            status: { $in: ['NEW', 'CONTACTED'] },
          },
        },
      );
      await requests.createIndex(
        { expiresAt: 1 },
        { name: 'ttl_clinic_website_booking_requests', expireAfterSeconds: 0 },
      );
    }
    await requests.insertOne(record);
    return { reference: record.reference, receivedAt: record.createdAt };
  }

  async list(tenantId: string, limit = 100): Promise<ClinicWebsiteBookingRequest[]> {
    const now = new Date();
    const db = await this.mongo.getDatabase();
    const rows = await db
      .collection<BookingRequestRow>('clinic_website_booking_requests')
      .find({ tenantId, expiresAt: { $gt: now } })
      .sort({ createdAt: -1, _id: -1 })
      .limit(Math.min(Math.max(limit, 1), 100))
      .toArray();
    return rows.map((row) => bookingRequestSchema.parse(row));
  }

  async changeStatus(
    tenantId: string,
    requestId: string,
    status: ClinicWebsiteBookingRequestStatus,
    actorId: string,
  ): Promise<ClinicWebsiteBookingRequest> {
    const db = await this.mongo.getDatabase();
    const collection = db.collection<BookingRequestRow>('clinic_website_booking_requests');
    const now = new Date();
    const currentRaw = await collection.findOne({
      _id: requestId,
      tenantId,
      expiresAt: { $gt: now },
    });
    if (!currentRaw) throw new ClinicWebsiteBookingRequestNotFoundError();
    const current = bookingRequestSchema.parse(currentRaw);
    if (current.status === 'CLOSED' || current.status === status) {
      throw new ClinicWebsiteBookingRequestConflictError();
    }
    const changed = await collection.updateOne(
      {
        _id: requestId,
        tenantId,
        status: current.status,
        expiresAt: { $gt: now },
      },
      {
        $set: {
          status,
          handledAt: now,
          handledBy: actorId,
          updatedAt: now,
        },
      },
    );
    if (changed.modifiedCount !== 1) throw new ClinicWebsiteBookingRequestConflictError();
    const updated = await collection.findOne({ _id: requestId, tenantId });
    return bookingRequestSchema.parse(updated);
  }
}
