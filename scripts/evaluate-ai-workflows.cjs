#!/usr/bin/env node
'use strict';

const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { performance } = require('node:perf_hooks');

const window = {};
for (const path of [
  'public/customer/workflow-assistant.js',
  'public/customer-admin/workflow-copilot.js',
]) {
  runInNewContext(readFileSync(path, 'utf8'), { window });
}

const customer = window.ThanarahCustomerWorkflowAssistant;
const staff = window.ThanarahWorkflowCopilot;
const account = { profile: { legalName: 'Synthetic Clinic', displayName: 'Synthetic Clinic' } };
const order = {
  _id: 'synthetic-order',
  status: 'SUBMITTED',
  packageCode: 'Pro',
  managerId: null,
  preliminary: false,
  requirements: [
    { key: 'registration', label: 'السجل التجاري', required: true },
    { key: 'address', label: 'إثبات العنوان', required: true },
  ],
};
const detail = {
  order,
  documents: [{ key: 'registration', status: 'APPROVED' }],
  catalogReadiness: { status: 'READY' },
};
const publishedCatalog = {
  ordersOpen: true,
  packages: [
    { code: 'Lite', nameAr: 'الأساسية', published: true, priceMinor: '19900', features: ['إدارة الطلبات'] },
    { code: 'Hidden', nameAr: 'غير منشورة', published: false },
  ],
};
const syntheticInquiry = {
  id: 'synthetic-inquiry',
  topic: 'technical',
  status: 'NEW',
  managerId: null,
  packageCode: null,
};
const cases = [
  {
    name: 'customer.profile_missing',
    run: () => {
      const result = customer.answer('profile', { account });
      return result.action === 'profile' && result.fieldKey === 'registrationNumber';
    },
  },
  {
    name: 'customer.published_packages',
    run: () => {
      const result = customer.answer('packages', { catalog: publishedCatalog });
      return result.action === 'new-order' &&
        result.lines.some((line) => line.includes('الأساسية')) &&
        result.lines.every((line) => !line.includes('غير منشورة'));
    },
  },
  {
    name: 'customer.rejects_unpublished_catalog',
    run: () => {
      const result = customer.answer('packages', {
        catalog: { ...publishedCatalog, demo: true, requestOnly: true },
      });
      return result.action === null &&
        result.lines.some((line) => line.includes('لا أستخدم مسودة'));
    },
  },
  {
    name: 'customer.missing_documents',
    run: () => {
      const result = customer.answer('documents', { orders: [order], detail });
      return result.lines.some((line) => line.includes('إثبات العنوان')) &&
        !result.lines.some((line) => line.includes('السجل التجاري'));
    },
  },
  {
    name: 'customer.order_status',
    run: () => {
      const result = customer.answer('status', { orders: [order] });
      return result.action === 'open-order' && result.orderId === order._id &&
        result.lines.some((line) => line.includes('مرسل للمراجعة'));
    },
  },
  {
    name: 'customer.no_order_requires_profile',
    run: () => {
      const result = customer.answer('status', { account, orders: [] });
      return result.action === 'profile' && result.fieldKey === 'registrationNumber';
    },
  },
  {
    name: 'staff.order_summary_and_next_step',
    run: () => {
      const result = staff.buildBrief(detail, ['customers.review'], 'staff-1', [
        { _id: 'staff-1', data: { status: 'ACTIVE' } },
      ]);
      return result.action === 'claim' &&
        result.summary.some((line) => line.includes('1 من 2')) &&
        result.steps.some((step) => step.text.includes('استلم الطلب'));
    },
  },
  {
    name: 'staff.order_permission_boundary',
    run: () => {
      const result = staff.buildBrief(detail, [], 'staff-1', [
        { _id: 'staff-1', data: { status: 'ACTIVE' } },
      ]);
      return result.action === null;
    },
  },
  {
    name: 'staff.inquiry_triage',
    run: () => {
      const result = staff.buildInquiryBrief(
        syntheticInquiry,
        ['customers.review'],
        'staff-1',
        [{ _id: 'staff-1', data: { status: 'ACTIVE' } }],
      );
      return result.action === 'claim' &&
        result.summary.some((line) => line.includes('الدعم الفني'));
    },
  },
  {
    name: 'staff.inquiry_permission_boundary',
    run: () => {
      const result = staff.buildInquiryBrief(syntheticInquiry, [], 'staff-1');
      return result.action === null;
    },
  },
];

const measurements = cases.map(({ name, run }) => {
  const startedAt = performance.now();
  let completed = false;
  try {
    completed = run() === true;
  } catch {
    completed = false;
  }
  return {
    name,
    completed,
    durationMs: Number((performance.now() - startedAt).toFixed(3)),
  };
});
const durations = measurements.map((item) => item.durationMs).sort((left, right) => left - right);
const completed = measurements.filter((item) => item.completed).length;
const percentile = (p) => durations[Math.max(0, Math.ceil(durations.length * p) - 1)] ?? 0;

const report = {
  mode: 'SYNTHETIC_LOCAL_RULES',
  measuredCases: measurements.length,
  completedCases: completed,
  completionRatePercent: Number(((completed / measurements.length) * 100).toFixed(1)),
  correctCases: completed,
  correctnessRatePercent: Number(((completed / measurements.length) * 100).toFixed(1)),
  failureCount: measurements.length - completed,
  latencyMs: {
    median: percentile(0.5),
    p95: percentile(0.95),
    max: durations.at(-1) ?? 0,
  },
  externalInferenceCalls: 0,
  estimatedExternalInferenceCostSar: 0,
  costNote: 'Paid inference was not called; hosting and engineering costs are not measured.',
  cases: measurements,
  limitation: 'Synthetic acceptance results are not a production baseline and do not establish a 90% target.',
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (report.failureCount > 0) process.exitCode = 1;
