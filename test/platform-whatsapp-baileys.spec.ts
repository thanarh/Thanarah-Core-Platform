import { describe, expect, it, vi } from 'vitest';
import type { Db } from 'mongodb';
import {
  clearMongoAuthState,
  useMongoAuthState,
} from '../src/platform-whatsapp/platform-whatsapp-baileys.auth-store';
import { PlatformWhatsAppBaileysService } from '../src/platform-whatsapp/platform-whatsapp-baileys.service';
import type { PlatformMongoClientManager } from '../src/platform-mongo/platform-mongo.client.manager';

function createFakeDb() {
  const store = new Map<string, Record<string, unknown>>();
  const collection = {
    findOne: vi.fn(async (query: { _id: string }) => store.get(query._id) ?? null),
    updateOne: vi.fn(async (query: { _id: string }, update: { $set: Record<string, unknown> }) => {
      const existing = store.get(query._id) ?? { _id: query._id };
      store.set(query._id, { ...existing, ...update.$set });
    }),
    deleteOne: vi.fn(async (query: { _id: string }) => {
      store.delete(query._id);
    }),
    deleteMany: vi.fn(async () => {
      store.clear();
    }),
  };
  return {
    store,
    db: { collection: vi.fn(() => collection) } as unknown as Db,
  };
}

describe('PlatformWhatsAppBaileys', () => {
  it('persists and clears Baileys credentials and signal keys in MongoDB', async () => {
    const { db, store } = createFakeDb();
    const bufferJson = {
      replacer: (_k: string, v: unknown) =>
        Buffer.isBuffer(v) ? { type: 'Buffer', data: v.toString('base64') } : v,
      reviver: (_k: string, v: unknown) =>
        v && typeof v === 'object' && (v as { type?: string }).type === 'Buffer'
          ? Buffer.from((v as { data: string }).data, 'base64')
          : v,
    };
    const proto = {
      Message: { AppStateSyncKeyData: { fromObject: (value: unknown) => value } },
    };

    const auth = await useMongoAuthState(
      db,
      bufferJson,
      () => ({ noiseKey: Buffer.from('abc') }),
      proto,
    );
    await auth.saveCreds();
    await auth.state.keys.set({ 'pre-key': { '1': { key: Buffer.from('xyz') } } });

    const loaded = await useMongoAuthState(db, bufferJson, () => ({}), proto);
    expect(Buffer.isBuffer(loaded.state.creds.noiseKey)).toBe(true);
    const keys = await loaded.state.keys.get('pre-key', ['1']);
    expect(Buffer.isBuffer((keys['1'] as { key: Buffer }).key)).toBe(true);

    await clearMongoAuthState(db);
    expect(store.size).toBe(0);
  });

  it('starts disabled by default and refuses sending when disconnected', async () => {
    const { db } = createFakeDb();
    const mongo = { getDatabase: vi.fn(async () => db) } as unknown as PlatformMongoClientManager;
    const service = new PlatformWhatsAppBaileysService(mongo);

    const status = await service.getStatus();
    expect(status.enabled).toBe(false);
    expect(status.state).toBe('DISABLED');
    expect(service.isReadyToSend()).toBe(false);

    await expect(service.sendTextMessage('+966500000000', 'test')).rejects.toThrow(
      /not connected/i,
    );
  });

  it('persists disabled toggle cleanly via setEnabled(false)', async () => {
    const { db } = createFakeDb();
    const mongo = { getDatabase: vi.fn(async () => db) } as unknown as PlatformMongoClientManager;
    const service = new PlatformWhatsAppBaileysService(mongo);

    const status = await service.setEnabled(false, '329151e3-ad9c-4e4c-942b-4176ef06ee72');
    expect(status.enabled).toBe(false);
    expect(status.state).toBe('DISABLED');
    expect(status.qrDataUrl).toBeNull();
  });
});
