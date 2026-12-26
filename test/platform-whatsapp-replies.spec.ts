import { describe, expect, it, vi } from 'vitest';
import { incomingSender, platformReply } from '../src/platform-whatsapp/platform-whatsapp-replies';

const now = Date.now();
const message = (remoteJid: string, age = 0) => ({
  key: { id: 'm1', remoteJid },
  message: { conversation: 'السلام عليكم' },
  messageTimestamp: Math.floor((now - age) / 1000),
});

function database(kind: 'verified' | 'listed' | 'unknown') {
  const findAccount = vi.fn(async (query: Record<string, unknown>) =>
    (kind === 'verified' && 'phoneVerification.status' in query) ||
    (kind === 'listed' && 'profile.phoneE164' in query)
      ? { _id: 'c1', fullName: 'سارة محمد' }
      : null,
  );
  const orders = {
    sort: () => ({ limit: () => ({ next: async () => ({ status: 'SUBMITTED' }) }) }),
  };
  return {
    collection: (name: string) =>
      name === 'customer_accounts' ? { findOne: findAccount } : { find: () => orders },
  } as never;
}

describe('Thanarah WhatsApp replies', () => {
  it('answers only recent messages from one person', () => {
    expect(incomingSender(message('966500000000@s.whatsapp.net'), now)?.phone).toBe(
      '+966500000000',
    );
    expect(incomingSender(message('123-456@g.us'), now)).toBeNull();
    expect(incomingSender(message('status@broadcast'), now)).toBeNull();
    expect(incomingSender(message('966500000000@s.whatsapp.net', 3_600_000), now)).toBeNull();
  });

  it('shares the name and order status only with a verified number', async () => {
    const url = 'https://example.test';
    const verified = await platformReply(database('verified'), '+966500000000', url);
    expect(verified).toContain('سارة');
    expect(verified).toContain('قيد المراجعة');
    for (const kind of ['listed', 'unknown'] as const) {
      const reply = await platformReply(database(kind), '+966500000000', url);
      expect(reply).not.toContain('سارة');
      expect(reply).toContain(`${url}/customer/`);
    }
  });
});
