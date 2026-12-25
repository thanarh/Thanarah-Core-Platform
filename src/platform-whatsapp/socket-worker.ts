import { ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';

interface Lease {
  _id: string;
  owner: string;
  until: Date;
}
interface Job {
  _id: string;
  channel: string;
  state: 'pending' | 'claimed' | 'done' | 'failed';
  payload: string;
  expiresAt: Date;
}
const unavailable = () =>
  new ServiceUnavailableException('تعذر الاتصال بخدمة واتساب. تحقق من اتصال القناة.');

// One elected socket host per channel group. Requests from other replicas use a
// short-lived encrypted mailbox. A claimed send is never replayed after failure.
export class SocketWorker {
  private readonly owner = randomUUID();
  private deadline = 0;
  private stopped = false;
  private renewing = false;
  private prepared = false;
  private polling = false;
  private heartbeat?: NodeJS.Timeout;
  private poll?: NodeJS.Timeout;
  private watchdog?: NodeJS.Timeout;
  private readonly key: Buffer;
  constructor(
    private mongo: PlatformMongoClientManager,
    private channel: string,
    secret: string,
    private acquired: () => Promise<void>,
    private lost: () => void,
    private methods: Map<string, (...args: never[]) => Promise<unknown>>,
  ) {
    if (!secret) throw unavailable();
    this.key = Buffer.from(hkdfSync('sha256', secret, 'thanarah-whatsapp', 'rpc:' + channel, 32));
  }
  get active() {
    return !this.stopped && this.deadline > Date.now();
  }
  async start() {
    this.heartbeat = setInterval(() => void this.renew(), 8000).unref();
    this.poll = setInterval(() => void this.receive(), 500).unref();
    await this.renew();
  }
  stop() {
    this.stopped = true;
    clearInterval(this.heartbeat);
    clearInterval(this.poll);
    this.drop();
  }
  private drop() {
    clearTimeout(this.watchdog);
    if (this.deadline) {
      this.deadline = 0;
      this.lost();
    }
  }
  private async renew() {
    if (this.renewing || this.stopped) return;
    this.renewing = true;
    const now = Date.now();
    try {
      const db = await this.mongo.getDatabase();
      if (!this.active) this.drop();
      if (!this.prepared) {
        await db
          .collection('wa_worker_jobs')
          .createIndexes([
            { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
            { key: { channel: 1, state: 1, expiresAt: 1 } },
          ]);
        this.prepared = true;
      }
      await db
        .collection<Lease>('wa_worker_leases')
        .updateOne(
          { _id: this.channel, $or: [{ owner: this.owner }, { until: { $lte: new Date(now) } }] },
          { $set: { owner: this.owner, until: new Date(now + 30000) } },
          { upsert: true, writeConcern: { w: 'majority' } },
        );
      if (this.stopped || Date.now() >= now + 20000) {
        this.drop();
        return;
      }
      const start = !this.active;
      if (start) this.drop();
      this.deadline = now + 20000;
      clearTimeout(this.watchdog);
      this.watchdog = setTimeout(() => this.drop(), this.deadline - Date.now()).unref();
      if (start) await this.acquired();
    } catch {
      this.drop();
    } finally {
      this.renewing = false;
    }
  }
  private pack(value: unknown, aad: string) {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(aad));
    const body = Buffer.concat([cipher.update(JSON.stringify(value ?? null)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
  }
  private unpack(payload: string, aad: string) {
    const data = Buffer.from(payload, 'base64'),
      cipher = createDecipheriv('aes-256-gcm', this.key, data.subarray(0, 12));
    cipher.setAAD(Buffer.from(aad));
    cipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString());
  }
  async request<T>(method: string, ...args: unknown[]): Promise<T> {
    const db = await this.mongo.getDatabase(),
      jobs = db.collection<Job>('wa_worker_jobs');
    if (
      this.stopped ||
      !(await db
        .collection<Lease>('wa_worker_leases')
        .findOne({ _id: this.channel, until: { $gt: new Date() } }))
    )
      throw unavailable();
    const _id = randomUUID(),
      expiresAt = new Date(Date.now() + 15000);
    await jobs.insertOne({
      _id,
      channel: this.channel,
      state: 'pending',
      payload: this.pack({ method, args }, _id),
      expiresAt,
    });
    while (Date.now() < expiresAt.getTime()) {
      await sleep(250);
      const job = await jobs.findOne({ _id });
      if (!job || job.state === 'failed') break;
      if (job.state === 'done') return this.unpack(job.payload, 'result:' + _id) as T;
    }
    throw unavailable();
  }
  private async receive() {
    if (!this.active || this.polling) return;
    this.polling = true;
    try {
      const jobs = (await this.mongo.getDatabase()).collection<Job>('wa_worker_jobs');
      for (let i = 0; i < 8 && this.active; i++) {
        const job = await jobs.findOneAndUpdate(
          { channel: this.channel, state: 'pending', expiresAt: { $gt: new Date() } },
          { $set: { state: 'claimed', payload: '' } },
          { sort: { expiresAt: 1 }, returnDocument: 'before', writeConcern: { w: 'majority' } },
        );
        if (!job || !this.active || job.expiresAt <= new Date()) return;
        try {
          const { method, args } = this.unpack(job.payload, job._id);
          const run = this.methods.get(method);
          if (!run) throw unavailable();
          const value = await run(...(args as never[]));
          await jobs.updateOne(
            { _id: job._id },
            { $set: { state: 'done', payload: this.pack(value, 'result:' + job._id) } },
          );
        } catch {
          await jobs.updateOne({ _id: job._id }, { $set: { state: 'failed' } });
        }
      }
    } catch {
      /* Never retry a claimed job; the caller reports an uncertain outcome. */
    } finally {
      this.polling = false;
    }
  }
}
