import { validProof } from '../src/common/public-resource-limits';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { UnauthorizedException } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';
import { PlatformAuthGuard } from '../src/auth/guards/platform-auth.guard';
import type { PlatformMongoClientManager } from '../src/platform-mongo/platform-mongo.client.manager';
import type { JourneyStore } from '../src/customer-journey/journey.store';
import {
  JourneyInquiries,
  type inquiryInputSchema,
} from '../src/customer-journey/journey.inquiries';
import {
  JourneyAdminInquiryController,
  JourneyPublicInquiryController,
} from '../src/customer-journey/journey.inquiry.controller';

function proofHeaders(operationId: string) {
  const stamp = Date.now();
  for (let n = 0; n < 100000; n++) {
    const proof = `${stamp}:${n}`;
    if (validProof(`inquiry:${operationId}`, proof)) return { 'x-request-proof': proof };
  }
  throw new Error('No test proof');
}
function syntheticInquiry(): z.input<typeof inquiryInputSchema> {
  return {
    operationId: randomUUID(),
    fullName: 'Synthetic website tester',
    email: 'inquiry@example.test',
    organization: 'Synthetic Clinic',
    phone: '+966500000001',
    topic: 'clinic',
    packageCode: 'Lite',
    message: 'Synthetic inquiry for testing only, no patient information.',
    consent: true,
    website: '',
    locale: 'ar',
  };
}

describe('Public inquiries: validation, idempotency and HTTP boundaries', () => {
  let app: NestFastifyApplication;
  let service: JourneyInquiries;
  const records = new Map<string, unknown>();
  const write = vi.fn(async (filter: { _id: string }, update: { $setOnInsert: unknown }) => {
    if (!records.has(filter._id)) records.set(filter._id, update.$setOnInsert);
    return records.get(filter._id);
  });
  const updateOne = vi.fn(async () => ({ acknowledged: true, modifiedCount: 1, upsertedCount: 0 }));
  const collection = () => ({
    findOneAndUpdate: write,
    findOne: async ({ _id }: { _id: string }) => records.get(_id),
    createIndex: async () => 'ttl',
    createIndexes: async () => [],
    updateOne,
  });
  const getDatabase = vi.fn(async () => ({ collection }));
  const read = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    records.clear();
    getDatabase.mockResolvedValue({ collection });
    service = new JourneyInquiries(
      { getDatabase } as unknown as PlatformMongoClientManager,
      { company: { read } } as unknown as JourneyStore,
    );
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot({ throttlers: [{ limit: 100, ttl: 60000 }] })],
      controllers: [JourneyPublicInquiryController, JourneyAdminInquiryController],
      providers: [
        { provide: JourneyInquiries, useValue: service },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
    })
      .overrideGuard(PlatformAuthGuard)
      .useValue({
        canActivate: () => {
          throw new UnauthorizedException();
        },
      })
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterEach(async () => {
    await app.close();
  });

  it('persists a validated lead and returns only its receipt after a majority write', async () => {
    const payload = syntheticInquiry();
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/customer-public/inquiries',
      payload,
      headers: proofHeaders(payload.operationId),
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      reference: `TH-${payload.operationId.toUpperCase()}`,
      receivedAt: expect.any(String),
    });
    expect(write).toHaveBeenCalledWith(
      { _id: payload.operationId },
      { $setOnInsert: expect.objectContaining({ status: 'NEW', createdAt: expect.any(Date) }) },
      expect.objectContaining({ upsert: true, writeConcern: { w: 'majority' } }),
    );
    expect(records.size).toBe(1);
  });
  it('separates clients behind the same Render and Cloudflare proxies', async () => {
    const submit = async (client: string) => {
      const payload = syntheticInquiry();
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/customer-public/inquiries',
        remoteAddress: '10.28.1.2',
        payload,
        headers: {
          ...proofHeaders(payload.operationId),
          'x-forwarded-for': `203.0.113.9, ${client}, 104.16.0.1`,
        },
      });
      expect(response.statusCode).toBe(201);
    };
    await submit('198.51.100.11');
    await submit('198.51.100.12');
    await submit('198.51.100.11');
    const calls = updateOne.mock.calls as unknown as Array<[{ _id: string }]>;
    expect(calls).toHaveLength(9);
    expect(calls[0][0]._id).not.toEqual(calls[3][0]._id);
    expect(calls[0][0]._id).toEqual(calls[6][0]._id);
  });
  it('skips only the IP quota for unresolved private peers', async () => {
    const payload = syntheticInquiry();
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/customer-public/inquiries',
      remoteAddress: '10.1.2.3',
      payload,
      headers: { ...proofHeaders(payload.operationId), 'x-forwarded-for': '198.51.100.1' },
    });
    expect(response.statusCode).toBe(201);
    expect(updateOne).toHaveBeenCalledTimes(2);
  });
  it('requires an operation-bound proof and fails closed on exhausted quotas', async () => {
    const payload = syntheticInquiry();
    const url = '/api/v1/customer-public/inquiries';
    expect((await app.inject({ method: 'POST', url, payload })).statusCode).toBe(400);
    expect(getDatabase).not.toHaveBeenCalled();
    updateOne.mockResolvedValueOnce({ acknowledged: true, modifiedCount: 0, upsertedCount: 0 });
    expect(
      (
        await app.inject({
          method: 'POST',
          url,
          payload,
          headers: proofHeaders(payload.operationId),
        })
      ).statusCode,
    ).toBe(429);
    expect(write).not.toHaveBeenCalled();
  });
  it('does not duplicate the inquiry when an uncertain request is retried', async () => {
    const payload = syntheticInquiry();
    const first = await service.create(payload);
    expect(await service.create(payload)).toEqual(first);
    expect(records.size).toBe(1);
  });
  it('recovers the original receipt when the database committed before the response failed', async () => {
    const payload = syntheticInquiry();
    write.mockImplementationOnce(async (filter, update) => {
      records.set(filter._id, update.$setOnInsert);
      throw new Error('Synthetic lost database response');
    });
    await expect(service.create(payload)).rejects.toMatchObject({ status: 503 });
    const receipt = await service.create(payload);
    expect(receipt.reference).toBe(`TH-${payload.operationId.toUpperCase()}`);
    expect(records.size).toBe(1);
  });
  it('rejects changing a payload under the same operation reference', async () => {
    const payload = syntheticInquiry();
    await service.create(payload);
    await expect(
      service.create({ ...payload, message: 'A different synthetic message.' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(records.size).toBe(1);
  });
  it.each([
    { consent: false },
    { website: 'https://spam.example.test' },
    { email: 'invalid' },
    { phone: '1234' },
    { message: 'short' },
    { packageCode: 'Enterprise' },
    { fullName: '' },
    { organization: '' },
    { topic: 'payments' },
    { role: 'OWNER' },
    { locale: 'other' },
    { message: 'x'.repeat(3001) },
  ])('rejects invalid input or honeypots before writing: %j', async (change) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/customer-public/inquiries',
      payload: { ...syntheticInquiry(), ...change },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('INQUIRY_INPUT_INVALID');
    expect(write).not.toHaveBeenCalled();
  });
  it('rejects the sixth submission from one IP with a real throttler guard', async () => {
    for (let n = 0; n < 5; n++) {
      const payload = syntheticInquiry();
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/customer-public/inquiries',
        payload,
        headers: proofHeaders(payload.operationId),
      });
      expect(response.statusCode).toBe(201);
    }
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/customer-public/inquiries',
      payload: syntheticInquiry(),
    });
    expect(response.statusCode).toBe(429);
    expect(records.size).toBe(5);
  });
  it('never exposes inquiry lists publicly or bypasses authentication', async () => {
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/customer-public/inquiries',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/customer-admin/inquiries',
        })
      ).statusCode,
    ).toBe(401);
    expect(read).not.toHaveBeenCalled();
  });
  it('fails closed with a sanitized error when storage is unavailable', async () => {
    const payload = syntheticInquiry();
    getDatabase.mockRejectedValueOnce(new Error('sensitive internal connection details'));
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/customer-public/inquiries',
      payload,
      headers: proofHeaders(payload.operationId),
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe('INQUIRY_STORAGE_UNAVAILABLE');
    expect(response.body).not.toContain('sensitive internal');
  });
  it('uses the company authorization snapshot for the employee-scoped inbox', async () => {
    read.mockRejectedValueOnce(new Error('denied'));
    await expect(service.list('synthetic-staff')).rejects.toThrow('denied');
    expect(read).toHaveBeenCalledWith('synthetic-staff', undefined, expect.any(Function));
  });
});
