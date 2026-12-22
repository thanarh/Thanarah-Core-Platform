import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('customer package price presentation', () => {
  it('renders the trusted currency markup instead of escaping it as visible text', () => {
    const source = readFileSync('public/customer/app.js', 'utf8');

    expect(source).toContain('${formatPackagePricing(pkg)}');
    expect(source).toContain('${formatPackagePricing(o.packageSnapshot)}');
    expect(source).not.toContain('esc(formatPackagePricing(');
  });

  it('lists Infinity above the other packages without preselecting it', () => {
    const source = readFileSync('public/customer/app.js', 'utf8');

    expect(source).toContain("const priority=['Infinity','Pro','Lite']");
    expect(source).toContain(
      "defaultCode=pkgs.some(item=>item.code==='Lite')?'Lite':pkgs[0]?.code",
    );
  });
});
