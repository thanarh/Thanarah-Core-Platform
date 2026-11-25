import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

async function renderPackages(catalog: Record<string, unknown>): Promise<string> {
  const nodes = new Map<string, { innerHTML?: string; textContent?: string }>();
  for (const id of [
    'app',
    'catalog-demo-notice',
    'packages-intro-copy',
    'services-list',
    'packages-list',
  ]) {
    nodes.set(id, {});
  }
  const context = {
    window: {
      JourneyApi: { catalog: async () => catalog },
      ThanarahCurrency: { valueMarkup: (amount: string) => `${amount} SAR` },
    },
    document: { getElementById: (id: string) => nodes.get(id) },
    location: { search: '' },
    URLSearchParams,
  };
  runInNewContext(readFileSync('public/welcome/app.js', 'utf8'), context);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return nodes.get('packages-list')?.innerHTML ?? '';
}

describe('Welcome package request actions', () => {
  const packageItem = {
    code: 'Lite',
    published: true,
    description: 'Clinic setup',
    features: [],
    priceMinor: '19900',
  };

  it('routes customers to a real inquiry when order intake is not published', async () => {
    const html = await renderPackages({
      demo: true,
      registrationOpen: true,
      ordersOpen: false,
      services: [],
      packages: [packageItem],
    });

    expect(html).toContain('href="/contact/?topic=clinic&amp;package=Lite"');
    expect(html).toContain('أرسل استفسارًا عن الباقة');
    expect(html).toContain('لا ينشئ طلبًا رسميًا');
    expect(html).not.toContain('aria-disabled="true"');
  });

  it('keeps the official order path when intake is enabled', async () => {
    const html = await renderPackages({
      demo: false,
      registrationOpen: true,
      ordersOpen: true,
      services: [],
      packages: [packageItem],
    });

    expect(html).toContain('href="/customer/?package=Lite"');
    expect(html).toContain('ابدأ بهذا الاختيار');
    expect(html).not.toContain('/contact/?topic=clinic');
  });

  it('routes preliminary intake to the customer order workflow, not the contact form', async () => {
    const html = await renderPackages({
      demo: true,
      requestOnly: true,
      registrationOpen: true,
      ordersOpen: true,
      services: [],
      packages: [packageItem],
    });

    expect(html).toContain('href="/customer/?package=Lite"');
    expect(html).toContain('قدّم طلبك الأولي');
    expect(html).toContain('لا ينشئ التزامًا ماليًا');
    expect(html).not.toContain('/contact/?topic=clinic');
  });

  it('does not expose an inquiry action for an unpublished package', async () => {
    const html = await renderPackages({
      demo: true,
      registrationOpen: true,
      ordersOpen: false,
      services: [],
      packages: [{ ...packageItem, published: false }],
    });

    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain('/contact/?topic=clinic');
  });
});
