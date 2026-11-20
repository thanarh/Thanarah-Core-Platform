import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync('public/appointments/app.js', 'utf8');
const start = source.indexOf('  async function submitSubscriptionTransfer(form) {');
const end = source.indexOf('\n  const handleSubmit', start);
const submissionSource = source.slice(start, end);

type Transfer = { id: string; status: string };
type Workspace = { tenantId: string };
type SubscriptionState = {
  workspace: Workspace | null;
  workspaceEpoch: number;
  subscriptionPortal: { transfers: Transfer[]; [key: string]: unknown } | null;
  subscriptionTransferOperationId: string;
  subscriptionTransferFile: File | null;
  subscriptionTransferMessage: string;
  subscriptionError?: unknown;
};
type FormParts = {
  input: { files: File[]; disabled: boolean };
  button: { disabled: boolean; textContent: string; isConnected: boolean };
  message: { textContent: string };
  form: { querySelector: (selector: string) => unknown };
};
type SubmitFunction = (form: FormParts['form']) => Promise<void>;

function createSubmitFunction(input: {
  state: SubscriptionState;
  submitTenantSubscriptionTransfer: (
    tenantId: string,
    file: File,
    idempotencyKey: string,
  ) => Promise<Transfer>;
  renderOverview: () => void;
}): SubmitFunction {
  const build = runInNewContext(
    `(function (state, permission, PERMISSIONS, window, api, renderOverview, expireSession, apiMessage) {
      ${submissionSource}
      return submitSubscriptionTransfer;
    })`,
  ) as (
    state: SubscriptionState,
    permission: (permissionCode: string) => boolean,
    permissions: { subscriptionPaymentsSubmit: string },
    window: { crypto: { randomUUID: () => string } },
    api: {
      submitTenantSubscriptionTransfer: typeof input.submitTenantSubscriptionTransfer;
    },
    renderOverview: () => void,
    expireSession: () => void,
    apiMessage: (error: { message?: string }) => string,
  ) => SubmitFunction;

  return build(
    input.state,
    (code) => code === 'tenant.subscriptions.payments.submit',
    { subscriptionPaymentsSubmit: 'tenant.subscriptions.payments.submit' },
    { crypto: { randomUUID: () => 'stable-transfer-operation' } },
    { submitTenantSubscriptionTransfer: input.submitTenantSubscriptionTransfer },
    input.renderOverview,
    vi.fn(),
    (error) => error.message || 'تعذر الإرسال',
  );
}

function createForm(file?: File): FormParts {
  const parts = {
    input: { files: file ? [file] : [], disabled: false },
    button: { disabled: false, textContent: 'إرسال الإيصال للمراجعة', isConnected: true },
    message: { textContent: '' },
  };
  return {
    ...parts,
    form: {
      querySelector: (selector: string): unknown => {
        if (selector === 'input[name="receipt"]') return parts.input;
        if (selector === 'button[type="submit"]') return parts.button;
        if (selector === '[data-subscription-transfer-message]') return parts.message;
        return null;
      },
    },
  };
}

function createState(tenantId: string): SubscriptionState {
  return {
    workspace: { tenantId },
    workspaceEpoch: 1,
    subscriptionPortal: { subscription: { id: `subscription-${tenantId}` }, transfers: [] },
    subscriptionTransferOperationId: '',
    subscriptionTransferFile: null,
    subscriptionTransferMessage: '',
  };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('clinic subscription transfer retries', () => {
  it('retries an uncertain upload with the same file and operation key', async () => {
    const state = createState('tenant-a');
    const receipt = { name: 'receipt.pdf', type: 'application/pdf', size: 128 } as File;
    const renderOverview = vi.fn();
    const calls: Array<{ tenantId: string; file: File; operationId: string }> = [];
    let attempt = 0;
    const submit = createSubmitFunction({
      state,
      submitTenantSubscriptionTransfer: (tenantId, file, operationId) => {
        calls.push({ tenantId, file, operationId });
        attempt += 1;
        if (attempt === 1) return Promise.reject(new TypeError('Network connection lost'));
        return Promise.resolve({ id: 'transfer-1', status: 'PENDING_REVIEW' });
      },
      renderOverview,
    });

    const firstForm = createForm(receipt);
    await submit(firstForm.form);

    expect(state.subscriptionTransferOperationId).toBe('stable-transfer-operation');
    expect(state.subscriptionTransferFile).toBe(receipt);
    expect(firstForm.input.disabled).toBe(true);
    expect(firstForm.button.textContent).toBe('إعادة المحاولة بالملف نفسه');
    expect(firstForm.button.disabled).toBe(false);

    const retryForm = createForm();
    retryForm.input.disabled = true;
    await submit(retryForm.form);

    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual({
      tenantId: 'tenant-a',
      file: receipt,
      operationId: 'stable-transfer-operation',
    });
    expect(calls[1]).toEqual(calls[0]);
    expect(state.subscriptionTransferOperationId).toBe('');
    expect(state.subscriptionTransferFile).toBeNull();
    expect(state.subscriptionPortal?.transfers).toEqual([
      { id: 'transfer-1', status: 'PENDING_REVIEW' },
    ]);
    expect(renderOverview).toHaveBeenCalledOnce();
  });

  it('ignores a completed old-tenant upload after switching workspaces', async () => {
    const state = createState('tenant-a');
    const receipt = { name: 'receipt.pdf', type: 'application/pdf', size: 128 } as File;
    const pending = deferred<Transfer>();
    const renderOverview = vi.fn();
    const submitTenantSubscriptionTransfer: (
      tenantId: string,
      file: File,
      operationId: string,
    ) => Promise<Transfer> = vi.fn(() => pending.promise);
    const submit = createSubmitFunction({
      state,
      submitTenantSubscriptionTransfer,
      renderOverview,
    });
    const form = createForm(receipt);

    const request = submit(form.form);
    expect(submitTenantSubscriptionTransfer).toHaveBeenCalledWith(
      'tenant-a',
      receipt,
      'stable-transfer-operation',
    );

    state.workspace = { tenantId: 'tenant-b' };
    state.workspaceEpoch += 1;
    state.subscriptionPortal = { subscription: { id: 'subscription-tenant-b' }, transfers: [] };
    state.subscriptionTransferOperationId = '';
    state.subscriptionTransferFile = null;
    pending.resolve({ id: 'transfer-a', status: 'PENDING_REVIEW' });
    await request;

    expect(state.subscriptionPortal).toEqual({
      subscription: { id: 'subscription-tenant-b' },
      transfers: [],
    });
    expect(renderOverview).not.toHaveBeenCalled();
  });
});
