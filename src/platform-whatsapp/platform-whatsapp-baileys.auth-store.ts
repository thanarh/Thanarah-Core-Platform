import type { Collection, Db } from 'mongodb';

export const WHATSAPP_BAILEYS_AUTH_COLLECTION = 'platform_whatsapp_baileys_auth';
export const WHATSAPP_BAILEYS_SETTINGS_COLLECTION = 'platform_whatsapp_baileys_settings';

interface BaileysAuthDocument {
  _id: string;
  payload: string;
  updatedAt: Date;
}

export interface BaileysBufferJson {
  replacer: (key: string, value: unknown) => unknown;
  reviver: (key: string, value: unknown) => unknown;
}

export interface BaileysProto {
  Message: {
    AppStateSyncKeyData: {
      fromObject: (value: unknown) => unknown;
    };
  };
}

export async function clearMongoAuthState(db: Db): Promise<void> {
  await db.collection<BaileysAuthDocument>(WHATSAPP_BAILEYS_AUTH_COLLECTION).deleteMany({});
}

export async function useMongoAuthState(
  db: Db,
  bufferJson: BaileysBufferJson,
  initAuthCreds: () => Record<string, unknown>,
  proto: BaileysProto,
  writable: () => boolean = () => true,
) {
  const col: Collection<BaileysAuthDocument> = db.collection<BaileysAuthDocument>(
    WHATSAPP_BAILEYS_AUTH_COLLECTION,
  );

  const readData = async (id: string): Promise<unknown> => {
    const doc = await col.findOne({ _id: id });
    if (!doc || typeof doc.payload !== 'string') return null;
    try {
      return JSON.parse(doc.payload, bufferJson.reviver);
    } catch {
      return null;
    }
  };

  const writeData = async (id: string, data: unknown): Promise<void> => {
    if (!writable()) throw new Error('Inactive WhatsApp socket');
    const payload = JSON.stringify(data, bufferJson.replacer);
    await col.updateOne(
      { _id: id },
      { $set: { payload, updatedAt: new Date() } },
      { upsert: true },
    );
  };

  const removeData = async (id: string): Promise<void> => {
    if (!writable()) throw new Error('Inactive WhatsApp socket');
    await col.deleteOne({ _id: id });
  };

  const creds = ((await readData('creds')) as Record<string, unknown> | null) ?? initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type: string, ids: string[]): Promise<Record<string, unknown>> => {
          const result: Record<string, unknown> = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`key:${type}:${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              result[id] = value;
            }),
          );
          return result;
        },
        set: async (data: Record<string, Record<string, unknown>>): Promise<void> => {
          const ops: Promise<void>[] = [];
          for (const category of Object.keys(data)) {
            const entries = data[category];
            if (!entries) continue;
            for (const id of Object.keys(entries)) {
              const value = entries[id];
              const keyId = `key:${category}:${id}`;
              ops.push(value ? writeData(keyId, value) : removeData(keyId));
            }
          }
          await Promise.all(ops);
        },
      },
    },
    saveCreds: async (): Promise<void> => {
      await writeData('creds', creds);
    },
  };
}
