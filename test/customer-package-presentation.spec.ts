import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('customer package price presentation', () => {
  it('renders the trusted currency markup instead of escaping it as visible text', () => {
    const source = readFileSync('public/customer/app.js', 'utf8');

    expect(source).toContain('${formatPackagePricing(pkg)}');
    expect(source).toContain('${orderPrice(o)}');
    expect(source).not.toContain('esc(orderPrice(');
    expect(source).not.toContain('esc(formatPackagePricing(');
  });

  it('offers the Main package with all four of its prices', () => {
    const source = readFileSync('public/customer/app.js', 'utf8');

    expect(source).toContain("const priority=['Main']");
    for (const label of ['شهريًا', 'لستة أشهر', 'سنويًا', 'مدى الحياة'])
      expect(source).toContain(label);
  });
});
