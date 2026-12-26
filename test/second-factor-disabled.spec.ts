import { describe, expect, it } from 'vitest';
import { SecondFactorService } from '../src/auth/services/second-factor.service';

describe('globally disabled second-factor enforcement', () => {
  it('allows password sessions without creating a factor assurance requirement', async () => {
    const service = new SecondFactorService();
    const record = { tokenVersion: 4 } as never;
    const proof = await service.login(record);

    expect(proof).toEqual({ version: 4, at: null });
    await expect(
      service.bind('user', 'session', proof, new Date(Date.now() + 60_000)),
    ).resolves.toBeUndefined();
    await expect(service.assert('user', 'session', 4, true)).resolves.toBeUndefined();
  });

  it('rejects retired setup and step-up flows without database access', async () => {
    const service = new SecondFactorService();
    await expect(service.prepare({ tokenVersion: 1 } as never, 'grant')).rejects.toMatchObject({
      response: { code: 'AUTH_MFA_DISABLED' },
    });
    await expect(service.stepUp('user', 'session', 1, '123456')).rejects.toMatchObject({
      response: { code: 'AUTH_MFA_DISABLED' },
    });
  });
});
