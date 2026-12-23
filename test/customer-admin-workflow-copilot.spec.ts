import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

type WorkflowCopilot = {
  buildBrief: (
    detail: unknown,
    permissions: string[],
    employeeId: string | null,
    employees: unknown[],
  ) => {
    action: string | null;
    steps: Array<{ text: string }>;
    disclosure: string;
  };
};

function copilot(): WorkflowCopilot {
  const context = { window: {} as Record<string, unknown> };
  runInNewContext(readFileSync('public/customer-admin/workflow-copilot.js', 'utf8'), context);
  return context.window.ThanarahWorkflowCopilot as WorkflowCopilot;
}

const activeEmployee = { _id: 'employee-1', data: { status: 'ACTIVE' } };

describe('customer operations workflow copilot', () => {
  it('recommends assigning a submitted request only to an active employee', () => {
    const result = copilot().buildBrief(
      {
        order: {
          status: 'SUBMITTED',
          managerId: null,
          requirements: [],
          preliminary: false,
        },
        documents: [],
      },
      ['customers.manage_all'],
      null,
      [activeEmployee],
    );

    expect(result.action).toBe('assign');
    expect(result.steps[0]?.text).toContain('موظفًا نشطًا');
  });

  it('prepares self-claim only for the active employee with review permission', () => {
    const result = copilot().buildBrief(
      {
        order: {
          status: 'SUBMITTED',
          managerId: null,
          requirements: [],
          preliminary: false,
        },
        documents: [],
      },
      ['customers.review'],
      'employee-1',
      [activeEmployee],
    );

    expect(result.action).toBe('claim');
  });

  it('shows catalog readiness and leaves the authorized activation under staff control', () => {
    const result = copilot().buildBrief(
      {
        order: {
          status: 'APPROVED',
          managerId: 'employee-1',
          requirements: [],
          preliminary: true,
        },
        catalogReadiness: { status: 'PLAN_NOT_ACTIVE' },
        documents: [],
      },
      ['customers.activate'],
      'employee-1',
      [activeEmployee],
    );

    expect(result.action).toBe('activate');
    expect(result.steps[0]?.text).toContain('غير نشطة');
    expect(result.steps[1]?.text).toContain('يدويًا');
  });

  it('reports missing paperwork and pending receipts without treating them as payment', () => {
    const result = copilot().buildBrief(
      {
        order: {
          status: 'SUBMITTED',
          managerId: 'employee-1',
          requirements: [{ key: 'commercial-register', label: 'السجل التجاري', required: true }],
          preliminary: false,
        },
        documents: [
          { key: 'bank-transfer-receipt', status: 'PENDING' },
          { key: 'commercial-register', status: 'PENDING' },
        ],
      },
      ['customers.activate'],
      'employee-1',
      [activeEmployee],
    );

    expect(result.steps.some((step) => step.text.includes('السجل التجاري'))).toBe(true);
    expect(result.steps.some((step) => step.text.includes('لا يثبت السداد'))).toBe(true);
  });

  it('keeps account actions unavailable without the required permission', () => {
    const result = copilot().buildBrief(
      {
        order: {
          status: 'APPROVED',
          managerId: 'employee-1',
          requirements: [],
          preliminary: false,
        },
        documents: [],
      },
      [],
      null,
      [],
    );

    expect(result.action).toBeNull();
    expect(result.disclosure).toContain('لا ينفذ أي إجراء تلقائيًا');
  });
});
