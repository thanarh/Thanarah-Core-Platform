import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { ClientSession, Db, Document } from 'mongodb';
import { toDataURL } from 'qrcode';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import {
  DEFAULT_ACCOUNTS,
  definitionFor,
  objectSchema,
  type ErpDefinition,
  type ErpField,
} from './clinic-erp.definitions';

export interface ErpRecord {
  _id: string;
  tenantId: string;
  type: string;
  number: string;
  status: 'ACTIVE' | 'DRAFT' | 'POSTED' | 'APPROVED' | 'REVERSED' | 'DISPOSED';
  data: Record<string, any>;
  version: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface JournalLine {
  accountId: string;
  costCenterId: string | null;
  debitMinor: number;
  creditMinor: number;
}

export interface JournalEntry {
  _id: string;
  tenantId: string;
  number: string;
  date: string;
  memo: string;
  sourceType: string;
  sourceKey: string;
  lines: JournalLine[];
  createdBy: string;
  createdAt: Date;
}

export interface Report {
  columns: string[];
  rows: Array<Array<string | number>>;
}

const RECORDS = 'clinic_erp_records';
const JOURNALS = 'clinic_erp_journals';
const STATE = 'clinic_erp_state';

export const toMinor = (value: unknown): number => Math.round(Number(value ?? 0) * 100);
const fromMinor = (value: number): number => value / 100;

/** Builds balanced ledger lines for a postable document. */
export function postingLines(
  type: string,
  data: Record<string, any>,
): JournalLine[] {
  const line = (accountId: string, debitMinor: number, creditMinor: number, costCenterId?: string): JournalLine => ({
    accountId, debitMinor, creditMinor, costCenterId: costCenterId ?? null,
  });
  let lines: JournalLine[];
  if (type === 'journal' || type === 'opening') {
    lines = data.lines.map((row: any) => line(row.account, toMinor(row.debit), toMinor(row.credit), row.costCenter));
    if (lines.some((row) => (row.debitMinor > 0) === (row.creditMinor > 0))) {
      throw new BadRequestException('كل طرف يجب أن يكون مدينًا أو دائنًا فقط.');
    }
  } else if (type === 'paymentVoucher' || type === 'receiptVoucher') {
    const amount = toMinor(data.amount);
    const [debit, credit] = type === 'paymentVoucher'
      ? [data.counterAccount, data.cashAccount]
      : [data.cashAccount, data.counterAccount];
    lines = [line(debit, amount, 0, data.costCenter), line(credit, 0, amount, data.costCenter)];
  } else if (type === 'cashTransfer') {
    if (data.fromAccount === data.toAccount) throw new BadRequestException('اختر حسابين مختلفين.');
    lines = [line(data.toAccount, toMinor(data.amount), 0), line(data.fromAccount, 0, toMinor(data.amount))];
  } else if (type === 'purchaseInvoice' || type === 'purchaseReturn') {
    const net = data.lines.reduce((sum: number, row: any) => sum + Math.round(Number(row.quantity) * toMinor(row.price)), 0);
    const vat = Math.round((net * Number(data.vatPercent ?? 0)) / 100);
    if (vat > 0 && !data.vatAccount) throw new BadRequestException('اختر حساب ضريبة المدخلات.');
    lines = [line(data.debitAccount, net, 0)];
    if (vat > 0) lines.push(line(data.vatAccount, vat, 0));
    lines.push(line(data.creditAccount, 0, net + vat));
    if (type === 'purchaseReturn') {
      lines = lines.map((row) => ({ ...row, debitMinor: row.creditMinor, creditMinor: row.debitMinor }));
    }
  } else if (type === 'invoiceReturn') {
    lines = [line(data.revenueAccount, toMinor(data.amount), 0), line(data.cashAccount, 0, toMinor(data.amount))];
  } else {
    throw new BadRequestException('هذا المستند لا يرحّل إلى الحسابات.');
  }
  const debit = lines.reduce((sum, row) => sum + row.debitMinor, 0);
  const credit = lines.reduce((sum, row) => sum + row.creditMinor, 0);
  if (debit <= 0 || debit !== credit) throw new BadRequestException('القيد غير متوازن: المدين لا يساوي الدائن.');
  return lines;
}

export function zatcaPayload(values: string[]): string {
  return Buffer.concat(values.map((value, index) => {
    const bytes = Buffer.from(value, 'utf8').subarray(0, 255);
    return Buffer.concat([Buffer.from([index + 1, bytes.length]), bytes]);
  })).toString('base64');
}

/** Straight-line depreciation for one month, never exceeding the remaining depreciable value. */
export function monthlyDepreciation(costMinor: number, salvageMinor: number, lifeMonths: number, accumulatedMinor: number): number {
  const depreciable = Math.max(0, costMinor - salvageMinor);
  const remaining = depreciable - accumulatedMinor;
  if (remaining <= 0 || lifeMonths < 1) return 0;
  const monthly = Math.floor(depreciable / Math.floor(lifeMonths));
  // The last instalment absorbs the rounding remainder.
  return remaining < monthly * 2 ? remaining : monthly;
}

@Injectable()
export class ClinicErpService {
  private ready?: Promise<void>;

  constructor(@Inject(PlatformMongoClientManager) private readonly mongo: PlatformMongoClientManager) {}

  private async collections() {
    const db = await this.mongo.getDatabase();
    const records = db.collection<ErpRecord>(RECORDS);
    const journals = db.collection<JournalEntry>(JOURNALS);
    const state = db.collection<{ _id: string; sequences?: Record<string, number>; closedYear?: number; revision?: number }>(STATE);
    this.ready ??= Promise.all([
      records.createIndex({ tenantId: 1, type: 1, createdAt: -1 }, { name: 'clinic_erp_records_list' }),
      records.createIndex({ tenantId: 1, type: 1, number: 1 }, { name: 'clinic_erp_records_number', unique: true }),
      journals.createIndex({ tenantId: 1, sourceKey: 1 }, { name: 'clinic_erp_journals_source', unique: true }),
      journals.createIndex({ tenantId: 1, date: 1 }, { name: 'clinic_erp_journals_date' }),
    ]).then(() => undefined).catch((error) => {
      this.ready = undefined;
      throw error;
    });
    await this.ready;
    return { db, records, journals, state };
  }

  private async nextNumber(tenantId: string, prefix: string, session?: ClientSession): Promise<string> {
    const { state } = await this.collections();
    const row = await state.findOneAndUpdate(
      { _id: tenantId },
      { $inc: { [`sequences.${prefix}`]: 1 } },
      { upsert: true, returnDocument: 'after', ...(session ? { session } : {}) },
    );
    return `${prefix}-${String(row?.sequences?.[prefix] ?? 1).padStart(5, '0')}`;
  }

  private definition(type: string): ErpDefinition {
    const found = definitionFor(type);
    if (!found) throw new NotFoundException('الصفحة غير موجودة.');
    return found;
  }

  private parse(definition: ErpDefinition, input: unknown): Record<string, any> {
    const result = objectSchema(definition.fields).safeParse(input);
    if (result.success) return result.data;
    const issue = result.error.issues[0];
    const field = definition.fields.find((entry) => entry.key === issue?.path[0]);
    throw new BadRequestException(`تحقق من الحقل: ${field?.label ?? 'البيانات'}`);
  }

  /** Every referenced id must belong to the same clinic. */
  private async assertReferences(tenantId: string, fields: ErpField[], data: Record<string, any>): Promise<void> {
    for (const field of fields) {
      const value = data[field.key];
      if (value === undefined) continue;
      if (field.type === 'lines') {
        for (const row of value) await this.assertReferences(tenantId, field.columns ?? [], row);
      } else if (field.type === 'ref') {
        const options = await this.options(tenantId, field.ref!);
        if (!options.some((option) => option.id === value)) throw new BadRequestException(`اختر قيمة صحيحة: ${field.label}`);
      }
    }
  }

  async options(tenantId: string, type: string): Promise<Array<{ id: string; label: string }>> {
    const { db, records } = await this.collections();
    if (type === 'supplier') {
      const rows = await db.collection<{ _id: string; id?: string; tenantId: string; name: string }>('tenant_clinic_inventory_suppliers')
        .find({ tenantId }).limit(1000).toArray();
      const own = rows.map((row) => ({ id: String(row.id ?? row._id), label: row.name }));
      return own.concat(await this.options(tenantId, 'erpSupplier'));
    }
    const rows = await records.find({ tenantId, type }, { projection: { data: 1, number: 1 } }).sort({ 'data.code': 1, createdAt: 1 }).limit(2000).toArray();
    return rows.map((row) => ({
      id: row._id,
      label: type === 'account' ? `${row.data.code} — ${row.data.name}` : String(row.data.name ?? row.number),
    }));
  }

  async list(tenantId: string, type: string, filter: { patientId?: string; state?: string } = {}) {
    this.definition(type);
    const { records } = await this.collections();
    const query: Document = { tenantId, type };
    if (filter.patientId) query['data.patientId'] = filter.patientId;
    if (filter.state) query['data.state'] = filter.state;
    const rows = await records.find(query, { projection: { 'data.image': 0 } }).sort({ createdAt: -1 }).limit(500).toArray();
    return rows.map(({ _id, tenantId: _tenant, createdBy: _by, ...row }) => ({ id: _id, ...row }));
  }

  async get(tenantId: string, type: string, id: string) {
    const { records } = await this.collections();
    const row = await records.findOne({ _id: id, tenantId, type });
    if (!row) throw new NotFoundException('السجل غير موجود.');
    const { _id, tenantId: _tenant, createdBy: _by, ...rest } = row;
    return { id: _id, ...rest };
  }

  async create(tenantId: string, actorId: string, type: string, input: unknown) {
    const definition = this.definition(type);
    const data = this.parse(definition, input);
    await this.assertReferences(tenantId, definition.fields, data);
    await this.assertMasterRules(tenantId, type, data);
    const { records } = await this.collections();
    const now = new Date();
    const record: ErpRecord = {
      _id: randomUUID(), tenantId, type, number: await this.nextNumber(tenantId, definition.prefix),
      status: definition.kind === 'document' ? 'DRAFT' : 'ACTIVE', data, version: 1,
      createdBy: actorId, createdAt: now, updatedAt: now,
    };
    await records.insertOne(record);
    return { id: record._id, number: record.number, status: record.status };
  }

  private async assertMasterRules(tenantId: string, type: string, data: Record<string, any>, id?: string) {
    const { records } = await this.collections();
    // One print profile per clinic and one extra profile per patient.
    if (type === 'printSettings' || type === 'patientProfile') {
      const existing = await records.findOne({ tenantId, type, ...(type === 'patientProfile' ? { 'data.patientId': data.patientId } : {}) });
      if (existing && existing._id !== id) throw new ConflictException('السجل موجود بالفعل. حدّث الصفحة.');
    }
    if (type !== 'account') return;
    const clash = await records.findOne({ tenantId, type, 'data.code': data.code });
    if (clash && clash._id !== id) throw new ConflictException('رقم الحساب مستخدم.');
    if (id && data.parent === id) throw new BadRequestException('لا يكون الحساب رئيسيًا لنفسه.');
  }

  async update(tenantId: string, type: string, id: string, version: number, input: unknown) {
    const definition = this.definition(type);
    const data = this.parse(definition, input);
    await this.assertReferences(tenantId, definition.fields, data);
    await this.assertMasterRules(tenantId, type, data, id);
    const { records } = await this.collections();
    const result = await records.updateOne(
      { _id: id, tenantId, type, version, status: definition.kind === 'document' ? 'DRAFT' : 'ACTIVE' },
      { $set: { data, updatedAt: new Date() }, $inc: { version: 1 } },
    );
    if (!result.matchedCount) throw new ConflictException('تغيّر السجل أو لم يعد قابلًا للتعديل. حدّث الصفحة.');
    return { id };
  }

  async remove(tenantId: string, type: string, id: string) {
    const definition = this.definition(type);
    const { records, journals } = await this.collections();
    if (definition.kind === 'master') {
      const usedByRecord = await records.find({ tenantId, _id: { $ne: id } }, { projection: { 'data.image': 0 } }).toArray();
      const usedByJournal = await journals.findOne({
        tenantId,
        $or: [{ 'lines.accountId': id }, { 'lines.costCenterId': id }, { sourceKey: { $regex: `^dep:${id.replace(/[^\w-]/gu, '')}:` } }],
      });
      if (usedByJournal || usedByRecord.some((row) => JSON.stringify(row.data).includes(`"${id}"`))) {
        throw new ConflictException('لا يمكن الحذف لأن السجل مستخدم.');
      }
    }
    const result = await records.deleteOne({ _id: id, tenantId, type, status: definition.kind === 'document' ? 'DRAFT' : 'ACTIVE' });
    if (!result.deletedCount) throw new ConflictException('لا يمكن حذف سجل مرحّل أو غير موجود.');
    return { id };
  }

  /** Next patient file number, unique per clinic. */
  async nextFileNumber(tenantId: string) {
    return { fileNumber: await this.nextNumber(tenantId, 'F') };
  }

  async qr(text: string) {
    return { image: await toDataURL(text, { margin: 1, width: 220 }) };
  }

  /** ZATCA phase-1 QR (TLV): seller, VAT number, timestamp, total, VAT amount. */
  async invoiceQr(tenantId: string, invoiceId: string) {
    const { db, records } = await this.collections();
    const settings = await records.findOne({ tenantId, type: 'printSettings' });
    const invoice = await db.collection<Document>('clinic_invoices').findOne({ _tenantId: tenantId, _id: invoiceId as never, status: 'ISSUED' });
    if (!invoice || !settings?.data.taxNumber) return { image: null };
    return this.qr(zatcaPayload([
      settings.data.name, settings.data.taxNumber, new Date(invoice.issuedAt).toISOString(),
      (Number(invoice.totals.totalMinor) / 100).toFixed(2), (Number(invoice.totals.taxMinor) / 100).toFixed(2),
    ]));
  }

  async seedAccounts(tenantId: string, actorId: string) {
    const { records } = await this.collections();
    const existing = await records.find({ tenantId, type: 'account' }).toArray();
    const codes = new Set(existing.map((row) => row.data.code));
    let added = 0;
    for (const [code, accountName, accountType] of DEFAULT_ACCOUNTS) {
      if (codes.has(code)) continue;
      await this.create(tenantId, actorId, 'account', { code, name: accountName, accountType });
      added += 1;
    }
    return { added };
  }

  private async accountByCode(tenantId: string, code: string): Promise<string> {
    const { records } = await this.collections();
    const row = await records.findOne({ tenantId, type: 'account', 'data.code': code });
    if (!row) throw new BadRequestException(`أضف الحساب ${code} أولًا (شجرة الحسابات ← الدليل الافتراضي).`);
    return row._id;
  }

  /**
   * Serialises ledger writes per clinic inside one transaction, so a year close
   * and a posting cannot interleave.
   */
  private async ledger<T>(tenantId: string, work: (session: ClientSession, closedYear: number) => Promise<T>): Promise<T> {
    const { state } = await this.collections();
    // The transaction helper sanitises errors, so keep the user-facing one.
    let rejected: HttpException | undefined;
    try {
      return await this.mongo.withTransaction(async (session) => {
        rejected = undefined;
        try {
          const lock = await state.findOneAndUpdate(
            { _id: tenantId }, { $inc: { revision: 1 } }, { upsert: true, returnDocument: 'after', session },
          );
          return await work(session, lock?.closedYear ?? 0);
        } catch (error) {
          if (error instanceof HttpException) rejected = error;
          throw error;
        }
      });
    } catch (error) {
      throw rejected ?? error;
    }
  }

  private assertOpen(dateValue: string, closedYear: number) {
    if (Number(dateValue.slice(0, 4)) <= closedYear) throw new ConflictException(`السنة ${closedYear} مقفلة.`);
  }

  private async write(
    session: ClientSession,
    closedYear: number,
    entry: Omit<JournalEntry, '_id' | 'number' | 'createdAt'>,
  ) {
    this.assertOpen(entry.date, closedYear);
    const { journals } = await this.collections();
    await journals.insertOne(
      { ...entry, _id: randomUUID(), number: await this.nextNumber(entry.tenantId, 'GL', session), createdAt: new Date() },
      { session },
    );
  }

  async post(tenantId: string, actorId: string, type: string, id: string) {
    const definition = this.definition(type);
    if (definition.kind !== 'document') throw new BadRequestException('هذا السجل لا يُرحّل.');
    const { records } = await this.collections();
    return this.ledger(tenantId, async (session, closedYear) => {
      const record = await records.findOne({ _id: id, tenantId, type, status: 'DRAFT' }, { session });
      if (!record) throw new ConflictException('المستند مرحّل بالفعل أو غير موجود.');
      const status = definition.posts ? 'POSTED' : 'APPROVED';
      if (definition.posts) {
        await this.write(session, closedYear, {
          tenantId, date: record.data.date, memo: `${definition.title} ${record.number} ${record.data.memo ?? ''}`.trim(),
          sourceType: type, sourceKey: `doc:${id}`, lines: postingLines(type, record.data), createdBy: actorId,
        });
      }
      await records.updateOne({ _id: id, tenantId }, { $set: { status, updatedAt: new Date() }, $inc: { version: 1 } }, { session });
      return { id, status };
    });
  }

  async reverse(tenantId: string, actorId: string, type: string, id: string, today: string) {
    const definition = this.definition(type);
    const { records, journals } = await this.collections();
    return this.ledger(tenantId, async (session, closedYear) => {
      const record = await records.findOne({ _id: id, tenantId, type, status: { $in: ['POSTED', 'APPROVED'] } }, { session });
      if (!record) throw new ConflictException('لا يوجد مستند مرحّل لعكسه.');
      const original = await journals.findOne({ tenantId, sourceKey: `doc:${id}` }, { session });
      if (original) {
        await this.write(session, closedYear, {
          tenantId, date: today > original.date ? today : original.date, memo: `عكس ${definition.title} ${record.number}`,
          sourceType: 'reversal', sourceKey: `reverse:${id}`, createdBy: actorId,
          lines: original.lines.map((row) => ({ ...row, debitMinor: row.creditMinor, creditMinor: row.debitMinor })),
        });
      }
      await records.updateOne({ _id: id, tenantId }, { $set: { status: 'REVERSED', updatedAt: new Date() }, $inc: { version: 1 } }, { session });
      return { id, status: 'REVERSED' };
    });
  }

  private async accumulated(tenantId: string, assetId: string, session: ClientSession): Promise<{ amount: number; months: Set<string> }> {
    const { journals } = await this.collections();
    const rows = await journals.find({ tenantId, sourceKey: { $regex: `^dep:${assetId}:` } }, { session }).toArray();
    return {
      amount: rows.reduce((sum, row) => sum + (row.lines[0]?.debitMinor ?? 0), 0),
      months: new Set(rows.map((row) => row.sourceKey.slice(-7))),
    };
  }

  async depreciate(tenantId: string, actorId: string, month: string) {
    const expense = await this.accountByCode(tenantId, '5200');
    const contra = await this.accountByCode(tenantId, '1590');
    const { records } = await this.collections();
    const assets = await records.find({ tenantId, type: 'asset', status: 'ACTIVE' }).toArray();
    const groups = await records.find({ tenantId, type: 'assetGroup' }).toArray();
    const [year, monthNumber] = month.split('-').map(Number);
    const monthEnd = new Date(Date.UTC(year!, monthNumber!, 0)).toISOString().slice(0, 10);
    let posted = 0;
    for (const asset of assets) {
      if (asset.data.purchaseDate > monthEnd) continue;
      const life = Number(groups.find((group) => group._id === asset.data.group)?.data.lifeMonths ?? 0);
      posted += await this.ledger(tenantId, async (session, closedYear) => {
        const done = await this.accumulated(tenantId, asset._id, session);
        if (done.months.has(month)) return 0;
        const amount = monthlyDepreciation(toMinor(asset.data.cost), toMinor(asset.data.salvage), life, done.amount);
        if (!amount) return 0;
        await this.write(session, closedYear, {
          tenantId, date: monthEnd, memo: `إهلاك ${asset.data.name} ${month}`, sourceType: 'depreciation',
          sourceKey: `dep:${asset._id}:${month}`, createdBy: actorId,
          lines: [
            { accountId: expense, costCenterId: null, debitMinor: amount, creditMinor: 0 },
            { accountId: contra, costCenterId: null, debitMinor: 0, creditMinor: amount },
          ],
        });
        return 1;
      });
    }
    return { posted };
  }

  async dispose(tenantId: string, actorId: string, input: { assetId: string; date: string; proceeds: number; cashAccount: string }) {
    const cost = await this.accountByCode(tenantId, '1500');
    const contra = await this.accountByCode(tenantId, '1590');
    const loss = await this.accountByCode(tenantId, '5900');
    if (!(await this.options(tenantId, 'account')).some((row) => row.id === input.cashAccount)) {
      throw new BadRequestException('اختر حساب التحصيل.');
    }
    const { records } = await this.collections();
    return this.ledger(tenantId, async (session, closedYear) => {
      const asset = await records.findOne({ _id: input.assetId, tenantId, type: 'asset', status: 'ACTIVE' }, { session });
      if (!asset) throw new ConflictException('الأصل غير موجود أو تم إنهاؤه.');
      const accumulated = (await this.accumulated(tenantId, asset._id, session)).amount;
      const costMinor = toMinor(asset.data.cost);
      const proceeds = toMinor(input.proceeds);
      const difference = costMinor - accumulated - proceeds;
      const lines: JournalLine[] = [
        { accountId: input.cashAccount, costCenterId: null, debitMinor: proceeds, creditMinor: 0 },
        { accountId: contra, costCenterId: null, debitMinor: accumulated, creditMinor: 0 },
        { accountId: loss, costCenterId: null, debitMinor: Math.max(difference, 0), creditMinor: Math.max(-difference, 0) },
        { accountId: cost, costCenterId: null, debitMinor: 0, creditMinor: costMinor },
      ].filter((row) => row.debitMinor || row.creditMinor);
      await this.write(session, closedYear, {
        tenantId, date: input.date, memo: `إنهاء أصل ${asset.data.name}`, sourceType: 'disposal',
        sourceKey: `dispose:${asset._id}`, lines, createdBy: actorId,
      });
      await records.updateOne({ _id: asset._id, tenantId }, { $set: { status: 'DISPOSED', updatedAt: new Date() }, $inc: { version: 1 } }, { session });
      return { id: asset._id };
    });
  }

  async closeYear(tenantId: string, actorId: string, year: number, currentYear: number) {
    if (year >= currentYear) throw new BadRequestException('لا يمكن إقفال سنة لم تنتهِ.');
    const retained = await this.accountByCode(tenantId, '3200');
    const { records, journals, state } = await this.collections();
    const accounts = await records.find({ tenantId, type: 'account' }).toArray();
    const incomeIds = new Set(accounts.filter((row) => ['REVENUE', 'EXPENSE'].includes(row.data.accountType)).map((row) => row._id));
    return this.ledger(tenantId, async (session, closedYear) => {
      if (year <= closedYear) throw new ConflictException('السنة مقفلة بالفعل.');
      const drafts = await records.countDocuments(
        { tenantId, status: 'DRAFT', type: { $nin: ['quote', 'purchaseRequest'] }, 'data.date': { $lte: `${year}-12-31` } }, { session },
      );
      if (drafts) throw new ConflictException(`يوجد ${drafts} مستند غير مرحّل حتى نهاية السنة.`);
      const balances = new Map<string, number>();
      const entries = await journals.find({ tenantId, date: { $lte: `${year}-12-31` } }, { session }).toArray();
      for (const entry of entries) {
        for (const row of entry.lines) {
          if (incomeIds.has(row.accountId)) {
            balances.set(row.accountId, (balances.get(row.accountId) ?? 0) + row.debitMinor - row.creditMinor);
          }
        }
      }
      const lines: JournalLine[] = [...balances.entries()].filter(([, balance]) => balance !== 0).map(([accountId, balance]) => ({
        accountId, costCenterId: null, debitMinor: Math.max(-balance, 0), creditMinor: Math.max(balance, 0),
      }));
      const net = lines.reduce((sum, row) => sum + row.debitMinor - row.creditMinor, 0);
      if (net !== 0) {
        lines.push({ accountId: retained, costCenterId: null, debitMinor: Math.max(-net, 0), creditMinor: Math.max(net, 0) });
      }
      if (lines.length) {
        await this.write(session, closedYear, {
          tenantId, date: `${year}-12-31`, memo: `إقفال سنة ${year}`, sourceType: 'yearClose',
          sourceKey: `close:${year}`, lines, createdBy: actorId,
        });
      }
      await state.updateOne({ _id: tenantId }, { $set: { closedYear: year } }, { session });
      return { year };
    });
  }

  private async invoiceData(db: Db, tenantId: string, from: string, to: string) {
    const invoices = await db.collection<Document>('clinic_invoices')
      .find({ _tenantId: tenantId, status: 'ISSUED' }).limit(5000).toArray();
    const transfers = await db.collection<Document>('clinic_invoice_transfers')
      .find({ _tenantId: tenantId, status: 'APPROVED' }).limit(5000).toArray();
    const within = (value: string) => value >= from && value <= to;
    const payments = invoices.flatMap((invoice) => (invoice.manualPayments ?? []).map((payment: Document) => ({
      id: String(payment.id), date: String(payment.receivedOn), source: String(payment.source), amountMinor: Number(payment.amountMinor),
      invoice: String(invoice.invoiceNumber ?? invoice.manualInvoiceNumber ?? ''),
    }))).concat(transfers.map((transfer) => ({
      id: String(transfer.id ?? transfer._id), date: new Date(transfer.reviewedAt).toISOString().slice(0, 10), source: 'تحويل بنكي',
      amountMinor: Number(transfer.amountMinor), invoice: '',
    })));
    return {
      invoices: invoices.filter((invoice) => within(String(invoice.invoiceDate))),
      payments: payments.filter((payment) => within(payment.date)),
    };
  }

  /** Posts issued clinic invoices and their received payments once each. */
  async postRevenue(tenantId: string, actorId: string, from: string, to: string) {
    const receivable = await this.accountByCode(tenantId, '1200');
    const revenue = await this.accountByCode(tenantId, '4100');
    const outputVat = await this.accountByCode(tenantId, '2200');
    const cash = await this.accountByCode(tenantId, '1100');
    const bank = await this.accountByCode(tenantId, '1110');
    const { db, journals } = await this.collections();
    const data = await this.invoiceData(db, tenantId, from, to);
    const pair = (debit: string, credit: string, amount: number): JournalLine[] => [
      { accountId: debit, costCenterId: null, debitMinor: amount, creditMinor: 0 },
      { accountId: credit, costCenterId: null, debitMinor: 0, creditMinor: amount },
    ];
    const entries = data.invoices.filter((invoice) => Number(invoice.totals?.totalMinor) > 0).map((invoice) => {
      const lines = pair(receivable, revenue, Number(invoice.totals.totalMinor));
      const tax = Number(invoice.totals.taxMinor ?? 0);
      if (tax > 0) {
        lines[1]!.creditMinor -= tax;
        lines.push({ accountId: outputVat, costCenterId: null, debitMinor: 0, creditMinor: tax });
      }
      return {
        sourceKey: `invoice:${invoice.id ?? invoice._id}`, date: String(invoice.invoiceDate),
        memo: `إيراد فاتورة ${invoice.invoiceNumber ?? invoice.manualInvoiceNumber ?? ''}`, lines,
      };
    }).concat(data.payments.map((payment) => ({
      sourceKey: `payment:${payment.id}`, date: payment.date, memo: `تحصيل فاتورة ${payment.invoice}`,
      lines: pair(/cash|نقد|كاش/iu.test(payment.source) ? cash : bank, receivable, payment.amountMinor),
    })));
    let posted = 0;
    for (const entry of entries) {
      posted += await this.ledger(tenantId, async (session, closedYear) => {
        if (await journals.findOne({ tenantId, sourceKey: entry.sourceKey }, { session })) return 0;
        if (Number(entry.date.slice(0, 4)) <= closedYear) return 0;
        await this.write(session, closedYear, { ...entry, tenantId, sourceType: 'revenue', createdBy: actorId });
        return 1;
      });
    }
    return { posted };
  }

  async report(tenantId: string, key: string, from: string, to: string, accountId?: string): Promise<Report> {
    const { db, records, journals } = await this.collections();
    const masters = await records.find({ tenantId, type: { $in: ['account', 'costCenter', 'assetGroup', 'asset'] } }).toArray();
    const label = (id: string | null) => {
      const row = masters.find((entry) => entry._id === id);
      return row ? (row.type === 'account' ? `${row.data.code} — ${row.data.name}` : String(row.data.name)) : '—';
    };
    const accountType = (id: string) => String(masters.find((entry) => entry._id === id)?.data.accountType ?? '');
    const entries = await journals.find({ tenantId, date: { $lte: to } }).sort({ date: 1, number: 1 }).limit(20000).toArray();
    const period = entries.filter((entry) => entry.date >= from);
    const sumBy = (source: JournalEntry[], keyOf: (row: JournalLine) => string) => {
      const totals = new Map<string, [number, number]>();
      for (const entry of source) {
        for (const row of entry.lines) {
          const current = totals.get(keyOf(row)) ?? [0, 0];
          totals.set(keyOf(row), [current[0] + row.debitMinor, current[1] + row.creditMinor]);
        }
      }
      return totals;
    };

    if (key === 'journals') {
      return {
        columns: ['القيد', 'التاريخ', 'البيان', 'الحساب', 'مدين', 'دائن'],
        rows: period.flatMap((entry) => entry.lines.map((row) => [entry.number, entry.date, entry.memo, label(row.accountId), fromMinor(row.debitMinor), fromMinor(row.creditMinor)])),
      };
    }
    if (key === 'trialBalance') {
      const rows: Report['rows'] = [...sumBy(entries, (row) => row.accountId).entries()]
        .map(([id, [debit, credit]]) => [label(id), fromMinor(debit), fromMinor(credit), fromMinor(debit - credit)])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      return { columns: ['الحساب', 'مدين', 'دائن', 'الرصيد'], rows };
    }
    if (key === 'ledger') {
      let balance = 0;
      const rows: Report['rows'] = [];
      for (const entry of entries) {
        for (const row of entry.lines.filter((line) => line.accountId === accountId)) {
          balance += row.debitMinor - row.creditMinor;
          if (entry.date >= from) rows.push([entry.date, entry.number, entry.memo, fromMinor(row.debitMinor), fromMinor(row.creditMinor), fromMinor(balance)]);
        }
      }
      return { columns: ['التاريخ', 'القيد', 'البيان', 'مدين', 'دائن', 'الرصيد'], rows };
    }
    if (key === 'operating') {
      const operating = period.filter((entry) => entry.sourceType !== 'yearClose');
      const totals = sumBy(operating, (row) => `${row.costCenterId ?? ''}|${row.accountId}`);
      let net = 0;
      const rows: Report['rows'] = [];
      for (const [group, [debit, credit]] of totals) {
        const [center, id] = group.split('|') as [string, string];
        const type = accountType(id);
        if (type !== 'REVENUE' && type !== 'EXPENSE') continue;
        net += credit - debit;
        rows.push([center ? label(center) : 'بدون مركز', label(id), type === 'REVENUE' ? fromMinor(credit - debit) : 0, type === 'EXPENSE' ? fromMinor(debit - credit) : 0]);
      }
      rows.push(['الصافي', '', fromMinor(net), '']);
      return { columns: ['مركز التكلفة', 'الحساب', 'الإيراد', 'المصروف'], rows };
    }
    if (key === 'assets') {
      return {
        columns: ['الأصل', 'المجموعة', 'تاريخ الشراء', 'التكلفة', 'مجمع الإهلاك', 'القيمة الدفترية', 'الحالة'],
        rows: masters.filter((row) => row.type === 'asset').map((asset) => {
          const accumulated = entries.filter((entry) => entry.sourceKey.startsWith(`dep:${asset._id}:`))
            .reduce((sum, entry) => sum + (entry.lines[0]?.debitMinor ?? 0), 0);
          const disposed = asset.status === 'DISPOSED';
          return [asset.data.name, label(asset.data.group), asset.data.purchaseDate, asset.data.cost, fromMinor(accumulated),
            disposed ? 0 : fromMinor(toMinor(asset.data.cost) - accumulated), disposed ? 'منتهي' : 'قائم'];
        }),
      };
    }
    if (key === 'purchases') {
      const documents = await records.find({
        tenantId, type: { $in: ['purchaseInvoice', 'purchaseReturn'] }, status: 'POSTED', 'data.date': { $gte: from, $lte: to },
      }).toArray();
      const suppliers = await this.options(tenantId, 'supplier');
      return {
        columns: ['المستند', 'التاريخ', 'المورد', 'النوع', 'الإجمالي شامل الضريبة'],
        rows: documents.map((row) => [
          row.number, row.data.date, suppliers.find((entry) => entry.id === row.data.supplier)?.label ?? '—',
          row.type === 'purchaseReturn' ? 'مرتجع' : 'شراء',
          fromMinor(postingLines(row.type, row.data).reduce((sum, line) => sum + line.debitMinor, 0)),
        ]),
      };
    }
    const clinic = await this.invoiceData(db, tenantId, from, to);
    if (key === 'medical') {
      return {
        columns: ['الفاتورة', 'التاريخ', 'العميل', 'الإجمالي', 'المدفوع'],
        rows: clinic.invoices.map((invoice) => [
          String(invoice.invoiceNumber ?? invoice.manualInvoiceNumber ?? ''), String(invoice.invoiceDate), String(invoice.recipientName),
          fromMinor(Number(invoice.totals?.totalMinor ?? 0)), fromMinor(Number(invoice.amountPaidMinor ?? 0)),
        ]),
      };
    }
    if (key === 'cashier') {
      const vouchers = await records.find({
        tenantId, type: { $in: ['receiptVoucher', 'paymentVoucher', 'invoiceReturn'] }, status: 'POSTED', 'data.date': { $gte: from, $lte: to },
      }).toArray();
      const rows: Report['rows'] = clinic.payments.map((payment) => [payment.date, 'تحصيل فاتورة', payment.invoice, payment.source, fromMinor(payment.amountMinor), 0]);
      for (const row of vouchers) {
        const incoming = row.type === 'receiptVoucher';
        rows.push([row.data.date, incoming ? 'سند قبض' : row.type === 'invoiceReturn' ? 'مرتجع فاتورة' : 'سند صرف', row.number,
          row.data.party ?? row.data.invoiceNumber, incoming ? row.data.amount : 0, incoming ? 0 : row.data.amount]);
      }
      rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      const total = (index: number) => fromMinor(rows.reduce((sum, row) => sum + toMinor(row[index]), 0));
      rows.push(['الإجمالي', '', '', '', total(4), total(5)]);
      return { columns: ['التاريخ', 'النوع', 'المرجع', 'الطرف / الطريقة', 'داخل', 'خارج'], rows };
    }
    throw new NotFoundException('التقرير غير موجود.');
  }
}
