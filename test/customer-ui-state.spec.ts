import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
function ui(api: Record<string, ReturnType<typeof vi.fn>> = {}) {
  const source = readFileSync('public/customer/app.js', 'utf8');
  const ending = /\n init\(\);\s*\}\)\(\);?\s*$/u;
  if (!ending.test(source))
    throw new Error('Customer UI boot changed; update the isolated renderer harness.');
  const app = { innerHTML: '', addEventListener: () => undefined };
  const retryButton = { addEventListener: () => undefined };
  const orderPanel = { innerHTML: '' };
  const elements: Record<string, Record<string, unknown>> = {
    'order-view': orderPanel,
    'close-new': {},
    'create-order': {},
  };
  const context = {
    window: {
      JourneyApi: api,
      JourneyFormat: {
        orderStatus: (value: string) => value,
        documentStatus: (value: string) => value,
        invoiceStatus: (value: string) => value,
        eventAction: (value: string) => value,
        money: (value: unknown) => String(value),
      },
    },
    document: {
      addEventListener: () => undefined,
      getElementById: (id: string) => (id === 'app' ? app : elements[id] || retryButton),
    },
    crypto: { randomUUID: () => 'synthetic-operation' },
    location: { origin: 'https://example.test', search: '' },
    URL,
    URLSearchParams,
    app,
    testRender: undefined as unknown as (data: unknown) => string,
    testOperation: undefined as unknown as (
      key: string,
      run: (id: string) => Promise<unknown>,
    ) => Promise<unknown>,
    testJourney: undefined as unknown as (data: unknown) => string,
    testRestoreError: undefined as unknown as (error: { message?: string }) => void,
    testPrimaryOrderAction: undefined as unknown as (orders: Array<Record<string, unknown>>) => {
      type: string;
      orderId?: string;
    },
    testTogglePassword: undefined as unknown as (
      input: { type: string; focus: ReturnType<typeof vi.fn> },
      button: { textContent: string; setAttribute: ReturnType<typeof vi.fn> },
    ) => void,
    testLoadPortalData: undefined as unknown as () => Promise<void>,
    testNewOrder: undefined as unknown as (code?: string) => Promise<void>,
    testOrderPanel: orderPanel,
  };
  runInNewContext(
    source.replace(
      ending,
      '\n globalThis.testRender=renderDetail;globalThis.testOperation=operationCall;globalThis.testJourney=(data)=>customerJourneyMarkup(data);globalThis.testDashboard=(data)=>customerDashboardMarkup(data);globalThis.testClinicAccounts=(data)=>customerClinicAccountsMarkup(data);globalThis.testFilterOrders=filterCustomerOrders;globalThis.testDocuments=(order,documents)=>documentRequirementsMarkup(order,documents);globalThis.testFinalTerms=(order)=>finalTermsSectionMarkup(order);globalThis.testProgress=(order)=>orderProgressMarkup(order);globalThis.testCatalogIssue=catalogOrderIssue;globalThis.testConfiguredPackages=configuredPackages;globalThis.testRestoreError=sessionRestoreError;globalThis.testPrimaryOrderAction=primaryOrderAction;globalThis.testTogglePassword=toggleCustomerPassword;globalThis.testLoadPortalData=loadPortalData;globalThis.testNewOrder=newOrder;\n})();',
    ),
    context,
  );
  return context;
}
function detail(status: string, available = false) {
  return {
    order: {
      _id: 'synthetic-order',
      status,
      packageCode: 'Lite',
      purpose: 'NEW',
      profile: {},
      requirements: [],
      termsText: 'Synthetic terms only',
      termsVersion: 2,
      open: !['DELIVERED', 'REJECTED', 'CANCELLED'].includes(status),
      createdAt: new Date(),
    },
    documents: [],
    events: [],
    invoices: [],
    review: null,
    delivery: { available, url: available ? '/clinic-setup/' : null },
    website: { status: 'NOT_CREATED', publicPath: null },
    domain: { hostname: null, status: 'NOT_CONFIGURED', verifiedAt: null },
  };
}
describe('Customer portal state and uncertain-operation regression', () => {
  it('shows the email challenge until the account email is verified', async () => {
    const email = 'customer@example.test';
    const me = vi
      .fn()
      .mockResolvedValueOnce({ account: { email } })
      .mockResolvedValueOnce({ account: { email, verifiedEmail: email } });
    const h = ui({ me });
    await h.testLoadPortalData();
    expect(h.testRender(detail('DRAFT'))).toContain('id="email-check"');
    await h.testLoadPortalData();
    expect(h.testRender(detail('DRAFT'))).not.toContain('id="email-check"');
  });
  it('measures one fewer sequential request on the customer workspace landing path', async () => {
    const pause = () => new Promise((resolve) => setTimeout(resolve, 40));
    const api = {
      me: vi.fn(async () => {
        await pause();
        return { account: {}, orders: [] };
      }),
      catalog: vi.fn(async () => {
        await pause();
        return { packages: [] };
      }),
    };
    const h = ui(api);
    const currentStart = performance.now();
    await h.testLoadPortalData();
    const currentMs = performance.now() - currentStart;
    expect(api.me).toHaveBeenCalledOnce();
    expect(api.catalog).not.toHaveBeenCalled();

    const previousStart = performance.now();
    await api.me();
    await api.catalog();
    const previousMs = performance.now() - previousStart;
    expect(previousMs).toBeGreaterThan(currentMs);
    console.info(
      `[customer-workspace-load] sequential API latency: ${Math.round(previousMs)}ms before, ${Math.round(currentMs)}ms after; requests: 2 → 1`,
    );
  });
  it('guides new customers to finish their clinic profile before starting a request', () => {
    const html = ui().testJourney({ account: { profile: {} }, orders: [] });
    expect(html).toContain('data-journey-action="profile"');
    expect(html).toContain('أكمل ملف المنشأة');
    expect(html).toContain('aria-current="step"');
  });
  it('offers a first request after the clinic profile is complete', () => {
    const profile = {
      legalName: 'Synthetic Clinic',
      displayName: 'Synthetic Clinic',
      registrationNumber: 'SYNTHETIC',
      taxNumber: 'SYNTHETIC-VAT',
      city: 'Test',
      address: 'Test',
      contactName: 'Synthetic Contact',
      phoneE164: '+966500000001',
    };
    const html = ui().testJourney({ account: { profile }, orders: [] });
    expect(html).toContain('data-journey-action="new-order"');
    expect(html).toContain('ابدأ طلبك الأول');
  });
  it('summarizes the customer dashboard from real order statuses', () => {
    const orders = [
      { status: 'DRAFT' },
      { status: 'CHANGES_REQUESTED' },
      { status: 'SUBMITTED' },
      { status: 'ACTIVE' },
      { status: 'DELIVERED' },
      { status: 'CANCELLED' },
    ];
    const html = ui().testDashboard({ orders });
    expect(html).toContain('<span>إجمالي الطلبات</span><strong>6</strong>');
    expect(html).toContain('<span>تحتاج إلى إجراء</span><strong>2</strong>');
    expect(html).toContain('<span>قيد المتابعة</span><strong>1</strong>');
    expect(html).not.toContain('عيادات مفعّلة');
    expect(html.match(/class="customer-summary-card/g) || []).toHaveLength(3);
  });
  it('shows real subscription dates and distinguishes verified ownership from a live domain', () => {
    const html = ui().testClinicAccounts({
      clinicAccounts: [
        {
          orderId: 'synthetic-order',
          clinicName: 'عيادة اختبار',
          packageName: 'باقة الاختبار',
          subscription: {
            status: 'ACTIVE',
            planName: 'Pro',
            startsAt: '2026-01-01T00:00:00.000Z',
            endsAt: '2026-01-31T00:00:00.000Z',
          },
          domain: { hostname: 'clinic.example.test', status: 'OWNERSHIP_VERIFIED' },
          website: { status: 'PUBLISHED', publicPath: '/clinic-sites/?slug=synthetic-clinic' },
        },
      ],
    });
    expect(html).toContain('مرحبًا بك في مساحات عياداتك');
    expect(html).toContain('Pro');
    expect(html).toContain('المدة المسجلة');
    expect(html).toContain('30 يوم');
    expect(html).toContain('ملكية النطاق مثبتة؛ جاهزية النشر غير مؤكدة');
    expect(html).toContain('فتح الموقع المنشور');
    expect(html).not.toContain('href="https://clinic.example.test"');
  });
  it('reveals and re-masks the customer password without submitting the form', () => {
    const h = ui();
    const input = { type: 'password', focus: vi.fn() };
    const button = { textContent: 'إظهار', setAttribute: vi.fn() };

    h.testTogglePassword(input, button);
    expect(input.type).toBe('text');
    expect(button.textContent).toBe('إخفاء');
    expect(button.setAttribute).toHaveBeenCalledWith('aria-pressed', 'true');

    h.testTogglePassword(input, button);
    expect(input.type).toBe('password');
    expect(button.textContent).toBe('إظهار');
    expect(button.setAttribute).toHaveBeenCalledWith('aria-pressed', 'false');

    expect(readFileSync('public/customer/app.js', 'utf8')).toContain(
      'id="auth-password-toggle" class="btn outline small customer-password-toggle" type="button"',
    );
  });
  it('filters order history by actionable, review, active, and closed states', () => {
    const filter = ui().testFilterOrders;
    const orders = [
      { status: 'DRAFT' },
      { status: 'CHANGES_REQUESTED' },
      { status: 'SUBMITTED' },
      { status: 'APPROVED' },
      { status: 'ACTIVE' },
      { status: 'DELIVERED' },
      { status: 'REJECTED' },
      { status: 'CANCELLED' },
    ];
    expect(filter(orders, 'action')).toHaveLength(2);
    expect(filter(orders, 'review')).toHaveLength(2);
    expect(filter(orders, 'active')).toHaveLength(2);
    expect(filter(orders, 'closed')).toHaveLength(2);
    expect(filter(orders, 'all')).toHaveLength(8);
  });
  it('blocks orders until real package details and published terms exist', () => {
    const h = ui();
    const empty = {
      registrationOpen: true,
      ordersOpen: true,
      termsText: '',
      packages: [{ code: 'Lite', published: true, description: '', features: [] }],
    };
    expect(h.testConfiguredPackages(empty)).toHaveLength(0);
    expect(h.testCatalogIssue(empty)).toContain('شروط تقديم الطلب');
    const configured = {
      registrationOpen: true,
      ordersOpen: true,
      termsText: 'Approved terms',
      packages: [
        { code: 'Pro', published: true, description: 'Approved package description', features: [] },
        { code: 'Draft', published: false, description: 'Not published', features: [] },
      ],
    };
    expect(h.testConfiguredPackages(configured)).toHaveLength(1);
    expect(h.testCatalogIssue(configured)).toBeNull();
    expect(h.testCatalogIssue({ ...configured, ordersOpen: false })).toContain('غير متاح');
    expect(h.testCatalogIssue({ ...configured, ordersOpen: false }, true)).toBeNull();
  });
  it('presents package choices as a non-binding draft before the customer sends it', async () => {
    const api = {
      catalog: vi.fn(async () => ({
        requestOnly: true,
        ordersOpen: true,
        termsText: 'طلب أولي للمراجعة فقط ولا ينشئ التزامًا ماليًا.',
        packages: [
          {
            code: 'Lite',
            published: true,
            description: 'ملف عيادة أساسي',
            features: ['إعداد الحساب', 'متابعة الفريق'],
          },
        ],
      })),
    };
    const h = ui(api);

    await h.testNewOrder('Lite');

    expect(h.testOrderPanel.innerHTML).toContain('class="package-choice-list"');
    expect(h.testOrderPanel.innerHTML).toContain('type="radio" name="packageCode"');
    expect(h.testOrderPanel.innerHTML).toContain('طلب أولي غير ملزم');
    expect(h.testOrderPanel.innerHTML).toContain('لن تصل إلى فريق المراجعة إلا بعد إرسالها');
    expect(h.testOrderPanel.innerHTML).not.toContain('priceMinor');
  });
  it('lets the customer pick one of the four terms of the Main package', async () => {
    const api = {
      catalog: vi.fn(async () => ({
        requestOnly: true,
        ordersOpen: true,
        termsText: 'طلب أولي للمراجعة فقط ولا ينشئ التزامًا ماليًا.',
        packages: [
          {
            code: 'Main',
            published: true,
            description: 'باقة ثنارة',
            features: [],
            priceMinor: '49900',
            semiAnnualPriceMinor: '229900',
            annualPriceMinor: '409900',
            lifetimePriceMinor: '10099900',
          },
        ],
      })),
    };
    const h = ui(api);

    await h.testNewOrder('Main');

    for (const term of ['MONTHLY', 'SEMI_ANNUAL', 'ANNUAL', 'LIFETIME'])
      expect(h.testOrderPanel.innerHTML).toContain(`name="term" value="${term}"`);
    expect(h.testOrderPanel.innerHTML).toContain('value="MONTHLY" checked');
  });
  it('routes an existing request to its details and reflects its current stage', () => {
    const profile = {
      legalName: 'Synthetic Clinic',
      displayName: 'Synthetic Clinic',
      registrationNumber: 'SYNTHETIC',
      taxNumber: 'SYNTHETIC-VAT',
      city: 'Test',
      address: 'Test',
      contactName: 'Synthetic Contact',
      phoneE164: '+966500000001',
    };
    const html = ui().testJourney({
      account: { profile },
      orders: [{ _id: 'synthetic-order', status: 'SUBMITTED', updatedAt: '2026-01-01T00:00:00Z' }],
    });
    expect(html).toContain('data-journey-action="open-order"');
    expect(html).toContain('data-order-id="synthetic-order"');
    expect(html).toContain('استلم فريق ثنارة الطلب للمراجعة');
  });
  it('prioritizes an open request over a newer delivered order in the journey card', () => {
    const profile = {
      legalName: 'Synthetic Clinic',
      displayName: 'Synthetic Clinic',
      registrationNumber: 'SYNTHETIC',
      taxNumber: 'SYNTHETIC-VAT',
      city: 'Test',
      address: 'Test',
      contactName: 'Synthetic Contact',
      phoneE164: '+966500000001',
    };
    const html = ui().testJourney({
      account: { profile },
      orders: [
        { _id: 'open-order', status: 'SUBMITTED', open: true, updatedAt: '2026-01-01T00:00:00Z' },
        { _id: 'delivered-order', status: 'DELIVERED', updatedAt: '2026-02-01T00:00:00Z' },
      ],
    });
    expect(html).toContain('data-order-id="open-order"');
    expect(html).toContain('استلم فريق ثنارة الطلب للمراجعة');
  });
  it('shows five journey steps and separates customer actions from Thanarah review', () => {
    const profile = {
      legalName: 'Synthetic Clinic',
      displayName: 'Synthetic Clinic',
      registrationNumber: 'SYNTHETIC',
      taxNumber: 'SYNTHETIC-VAT',
      city: 'Test',
      address: 'Test',
      contactName: 'Synthetic Contact',
      phoneE164: '+966500000001',
    };
    const html = ui().testJourney({
      account: { profile },
      orders: [{ _id: 'synthetic-order', status: 'SUBMITTED', preliminary: true }],
    });
    expect(html.match(/class="customer-journey-number"/gu)).toHaveLength(5);
    expect(html).toContain('لا يلزمك إجراء الآن');
    expect(html).toContain('إجراء العميل');
    expect(html).toContain('إجراء الفريق');
    expect(html).toContain('ينشئ النظام العيادة والاشتراك بحالة تجهيز');
  });
  it('routes the main action to an existing open order instead of creating a duplicate', () => {
    const action = ui().testPrimaryOrderAction([
      { _id: 'delivered-order', status: 'DELIVERED', deliveredAt: '2026-02-01T00:00:00Z' },
      { _id: 'open-order', status: 'SUBMITTED', open: true },
    ]);
    expect(action).toEqual({ type: 'open', orderId: 'open-order' });
  });
  it('offers renewal from the latest delivered order when no order is open', () => {
    const action = ui().testPrimaryOrderAction([
      { _id: 'older-delivery', status: 'DELIVERED', deliveredAt: '2026-01-01T00:00:00Z' },
      { _id: 'latest-delivery', status: 'DELIVERED', deliveredAt: '2026-02-01T00:00:00Z' },
    ]);
    expect(action).toMatchObject({ type: 'renew', orderId: 'latest-delivery' });
  });
  it('marks the full journey complete only after customer receipt', () => {
    const profile = {
      legalName: 'Synthetic Clinic',
      displayName: 'Synthetic Clinic',
      registrationNumber: 'SYNTHETIC',
      taxNumber: 'SYNTHETIC-VAT',
      city: 'Test',
      address: 'Test',
      contactName: 'Synthetic Contact',
      phoneE164: '+966500000001',
    };
    const html = ui().testJourney({
      account: { profile },
      orders: [{ _id: 'synthetic-order', status: 'DELIVERED', updatedAt: '2026-01-01T00:00:00Z' }],
    });
    expect(html).toContain('عرض استلام العيادة');
    expect(html.match(/class="is-complete[^"]*"/gu)).toHaveLength(5);
  });
  it('offers acknowledgment only while the checked account awaits receipt', () => {
    const render = ui().testRender;
    expect(render(detail('ACTIVE', true))).toContain('id="acknowledge"');
    expect(render(detail('ACTIVE', false))).not.toContain('id="acknowledge"');
    expect(render(detail('APPROVED'))).not.toContain('id="acknowledge"');
  });
  it('shows required-document status and review feedback in the order details', () => {
    const html = ui().testDocuments(
      { requirements: [{ key: 'registration', label: 'السجل التجاري', required: true }] },
      [
        {
          key: 'registration',
          fileName: 'record.pdf',
          status: 'REJECTED',
          reason: 'الصورة غير واضحة',
        },
      ],
    );
    expect(html).toContain('السجل التجاري');
    expect(html).toContain('مطلوب استكمال');
    expect(html).toContain('الصورة غير واضحة');
  });
  it('shows final terms as optional and keeps them out of the activation gate', () => {
    const render = ui().testRender;
    const order = {
      ...detail('SUBMITTED').order,
      preliminary: true,
      finalTerms: {
        version: 1,
        text: 'Synthetic final terms for this customer request.',
        acceptedAt: null,
        acceptedBy: null,
        acceptedVersion: null,
      },
    };
    const html = render({ ...detail('SUBMITTED'), order, bankTransfer: { pendingApproval: true } });
    expect(html).toContain('id="accept-final-terms"');
    expect(html).toContain('name="accepted"');
    expect(html).not.toContain('name="accepted" required');
    expect(html).toContain('اختياري — لا يوقف التفعيل');
    expect(html).toContain('موافقتك على هذه الشروط اختيارية');
    expect(html.indexOf('id="accept-final-terms"')).toBeLessThan(
      html.indexOf('بيانات الدفع غير متاحة بعد'),
    );
  });
  it('does not show a waiting-for-terms blocker when the request has no final terms', () => {
    const html = ui().testFinalTerms({ preliminary: true, finalTerms: null });
    expect(html).toBe('');
  });
  it('does not ask for final-term acceptance after clinic activation', () => {
    const order = {
      ...detail('ACTIVE').order,
      preliminary: true,
      finalTerms: {
        version: 1,
        text: 'Synthetic final terms for this customer request.',
        acceptedAt: null,
        acceptedBy: null,
        acceptedVersion: null,
      },
    };
    const html = ui().testRender({ ...detail('ACTIVE'), order });
    expect(html).toContain('اختياري — لا يوقف التفعيل');
    expect(html).not.toContain('id="accept-final-terms"');
    expect(html).not.toContain('لن يمكن اعتماد الطلب قبل موافقتك');
  });
  it('marks the next customer action at each request stage', () => {
    const render = ui().testProgress;
    expect(render({ status: 'DRAFT' })).toContain('aria-current="step"');
    expect(render({ status: 'CHANGES_REQUESTED' })).toContain('بيانات العيادة والمستندات');
    expect(render({ status: 'SUBMITTED' })).toContain('مراجعة فريق ثنارة');
    expect(render({ status: 'APPROVED' })).toContain('تجهيز التفعيل');
    expect(render({ status: 'ACTIVE' })).toContain('استلام حساب العيادة');
    expect(render({ status: 'DELIVERED' }).match(/class="is-complete[^"]*"/gu)).toHaveLength(5);
  });
  it('shows the welcome dashboard and feedback after automatic delivery', () => {
    const render = ui().testRender;
    const deliveredDetail = detail('DELIVERED', true);
    const html = render({
      ...deliveredDetail,
      order: { ...deliveredDetail.order, packageSnapshot: { code: 'Pro', nameAr: 'برو' } },
      subscription: {
        status: 'ACTIVE',
        planName: 'Pro',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2027-12-01T00:00:00.000Z',
      },
    });
    expect(html).toContain('مرحبًا بك في ثنارة');
    expect(html).toContain('حساب عيادتك جاهز');
    expect(html).toContain('إغلاق الطلب تلقائيًا');
    expect(html).toContain('لوحة العيادة');
    expect(html).toContain('محرر موقع العيادة');
    expect(html).toContain('بداية الاشتراك');
    expect(html).toContain('نهاية الاشتراك');
    expect(html).toContain('365 يوم');
    expect(html).toContain('id="review-form"');
    expect(html).not.toContain('id="acknowledge"');
    expect(render(detail('REJECTED'))).not.toContain('id="renew"');
    expect(render(detail('CANCELLED'))).not.toContain('id="renew"');
  });
  it('shows a published site link but never presents TXT ownership as a live custom domain', () => {
    const deliveredDetail = detail('DELIVERED', true);
    const html = ui().testRender({
      ...deliveredDetail,
      website: { status: 'PUBLISHED', publicPath: '/clinic-sites/?slug=synthetic-clinic' },
      domain: {
        hostname: 'clinic.example.test',
        status: 'OWNERSHIP_VERIFIED',
        verifiedAt: '2026-12-24T10:00:00.000Z',
      },
    });
    expect(html).toContain('ملكية النطاق مثبتة؛ جاهزية النشر غير مؤكدة');
    expect(html).toContain('الموقع المنشور');
    expect(html).toContain('/clinic-sites/?slug=synthetic-clinic');
    expect(html).not.toContain('href="https://clinic.example.test"');
  });
  it('shows invoice drafts before activation without presenting them as issued', () => {
    const d = {
      ...detail('APPROVED'),
      invoices: [{ _id: 'synthetic-invoice', number: null, status: 'DRAFT', totalMinor: '10006' }],
    };
    expect(ui().testRender(d)).toContain('مسودة غير صادرة');
  });
  it('does not lock unrelated mutations after the known unconfigured WhatsApp rejection', async () => {
    const call = ui().testOperation;
    await expect(
      call('whatsapp', async () => {
        throw { status: 503, code: 'CUSTOMER_WHATSAPP_UNAVAILABLE' };
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_WHATSAPP_UNAVAILABLE' });
    expect(await call('profile', async () => 42)).toBe(42);
  });
  it('retains the operation reference on an uncertain server failure until the same action resolves', async () => {
    const call = ui().testOperation;
    await expect(
      call('profile', async () => {
        throw { status: 503 };
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(() => call('create-order', async () => 42)).toThrow('هناك عملية سابقة غير مؤكدة');
    expect(await call('profile', async () => 42)).toBe(42);
    expect(await call('create-order', async () => 43)).toBe(43);
  });
  it('offers retry instead of presenting a temporary session outage as logout', () => {
    const h = ui();
    h.testRestoreError({ message: 'Service temporarily unavailable' });
    expect(h.app.innerHTML).toContain('لم يتم إنهاء الجلسة');
    expect(h.app.innerHTML).toContain('id="retry-session"');
    expect(h.app.innerHTML).not.toContain('id="auth-form"');
  });
});
