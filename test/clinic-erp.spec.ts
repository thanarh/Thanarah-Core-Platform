import { describe, expect, it } from 'vitest';
import { ERP_DEFINITIONS, objectSchema, definitionFor } from '../src/clinic-erp/clinic-erp.definitions';
import { monthlyDepreciation, postingLines } from '../src/clinic-erp/clinic-erp.service';

const totals = (lines: ReturnType<typeof postingLines>) => [
  lines.reduce((sum, row) => sum + row.debitMinor, 0),
  lines.reduce((sum, row) => sum + row.creditMinor, 0),
];

describe('clinic ERP ledger rules', () => {
  it('posts balanced entries for vouchers, purchases with VAT and returns', () => {
    const voucher = postingLines('paymentVoucher', { amount: 10.05, cashAccount: 'cash', counterAccount: 'rent' });
    expect(voucher.map((row) => [row.accountId, row.debitMinor, row.creditMinor])).toEqual([['rent', 1005, 0], ['cash', 0, 1005]]);
    const purchase = {
      debitAccount: 'buy', creditAccount: 'payable', vatAccount: 'vat', vatPercent: 15,
      lines: [{ quantity: 3, price: 33.33 }],
    };
    expect(totals(postingLines('purchaseInvoice', purchase))).toEqual([11499, 11499]);
    expect(postingLines('purchaseReturn', purchase)[0]).toMatchObject({ accountId: 'buy', creditMinor: 9999 });
  });

  it('rejects unbalanced or two-sided journal lines', () => {
    expect(() => postingLines('journal', { lines: [{ account: 'a', debit: 5 }, { account: 'b', credit: 4 }] })).toThrow();
    expect(() => postingLines('journal', { lines: [{ account: 'a', debit: 5, credit: 5 }] })).toThrow();
  });

  it('depreciates straight-line and ends exactly at the salvage value', () => {
    let accumulated = 0;
    let months = 0;
    for (let amount = monthlyDepreciation(10000, 0, 3, 0); amount; amount = monthlyDepreciation(10000, 0, 3, accumulated)) {
      accumulated += amount;
      months += 1;
    }
    expect([accumulated, months]).toEqual([10000, 3]);
  });

  it('validates input strictly and defines every referenced master', () => {
    const schema = objectSchema(definitionFor('receiptVoucher')!.fields);
    expect(schema.safeParse({ date: '2026-02-30', party: 'x', amount: 1, cashAccount: 'a', counterAccount: 'b' }).success).toBe(false);
    expect(schema.safeParse({ date: '2026-02-01', party: 'x', amount: 1, cashAccount: 'a', counterAccount: 'b', tenantId: 'z' }).success).toBe(false);
    const refs = ERP_DEFINITIONS.flatMap((d) => d.fields.flatMap((f) => [f, ...(f.columns ?? [])])).flatMap((f) => (f.ref ? [f.ref] : []));
    for (const ref of refs) if (ref !== 'supplier') expect(definitionFor(ref)).toBeDefined();
  });

  it('gives every menu page a server definition', () => {
    const script = require('node:fs').readFileSync('public/clinic-system/app.js', 'utf8') as string;
    for (const [, type] of script.matchAll(/doc\('[^']+', '([A-Za-z]+)'\)/gu)) expect(definitionFor(type!)).toBeDefined();
  });
});

describe('clinic reception rules', () => {
  it('keeps patient records off the finance routes and encodes the ZATCA QR fields', async () => {
    const source = require('node:fs').readFileSync('src/clinic-erp/clinic-erp.controller.ts', 'utf8') as string;
    expect(source).toContain("const receptionType = z.enum(['consent', 'visit', 'patientProfile'])");
    expect(source).toContain('!receptionType.safeParse(value).success');
    const { zatcaPayload } = await import('../src/clinic-erp/clinic-erp.service');
    const bytes = Buffer.from(zatcaPayload(['عيادة', '300000000000003']), 'base64');
    expect([bytes[0], bytes[1]]).toEqual([1, Buffer.byteLength('عيادة')]);
    expect(bytes.subarray(-15).toString()).toBe('300000000000003');
  });
});
