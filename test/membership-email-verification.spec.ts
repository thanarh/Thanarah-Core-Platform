import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { MembershipEmailVerification } from '../src/tenant/membership-email-verification';
import { PasswordPolicyService } from '../src/auth/security/password-policy.service';

function fixture() {
  const id = randomUUID();
  const email = 'recipient@example.test';
  const password = 'New-fixture-password1';
  let stored: any;
  const challenges = {
    replaceOne: vi.fn(async (_filter, doc) => {
      stored = doc;
    }),
    findOneAndUpdate: vi.fn(async (filter) =>
      stored && filter.digest === stored.digest && stored.expiresAt > filter.expiresAt.$gt
        ? stored
        : null,
    ),
    deleteOne: vi.fn(async () => {
      stored = null;
      return { deletedCount: 1 };
    }),
  };
  const users = {
    findOne: vi.fn(async () => ({ _id: id, passwordHash: 'previous' })),
    updateOne: vi.fn(async () => ({ matchedCount: 1 })),
  };
  const sessions = { updateMany: vi.fn() };
  const roles = { findOne: vi.fn() };
  const collections: Record<string, unknown> = {
    platform_users: users,
    membership_email_challenges: challenges,
    platform_sessions: sessions,
    clinic_standalone_credentials: {updateMany: vi.fn()},
    customer_accounts: { findOne: async () => ({ userId: id }) },
    platform_user_roles: roles,
  };
  const session = {};
  const mongo = {
    getDatabase: async () => ({
      collection: (name: string) => collections[name] ?? { findOne: async () => null },
    }),
    withTransaction: async (run: any) => run(session),
  };
  const mail = { sendMembershipVerification: vi.fn() };
  const hasher = { verify: async () => false, hash: async () => 'replacement' };
  const service = new MembershipEmailVerification(
    mongo as never,
    mail as never,
    hasher as never,
    new PasswordPolicyService(),
  );
  const issue = async () => {
    await service.issue(id, email, 4);
    return { token: mail.sendMembershipVerification.mock.calls[0][1], password };
  };
  return { id, email, service, issue, mail, users, sessions, session, roles, stored: () => stored };
}

it('binds verification to the recipient and replaces credentials and sessions once', async () => {
  const h = fixture();
  const input = await h.issue();
  expect(h.mail.sendMembershipVerification).toHaveBeenCalledWith(h.email, input.token);
  expect(JSON.stringify(h.stored())).not.toContain(input.token);
  await expect(h.service.confirm(input)).resolves.toEqual({ verified: true });
  expect(h.users.updateOne).toHaveBeenCalledWith(
    expect.objectContaining({
      _id: h.id,
      email: h.email,
      tokenVersion: 4,
      verifiedEmail: { $ne: h.email },
    }),
    expect.objectContaining({
      $inc: { tokenVersion: 1 },
      $set: expect.objectContaining({ passwordHash: 'replacement', verifiedEmail: h.email, mustChangePassword: false }),
    }),
    { session: h.session },
  );
  expect(h.sessions.updateMany).toHaveBeenCalledWith(
    { userId: h.id, status: 'ACTIVE' },
    { $set: expect.objectContaining({ status: 'REVOKED' }) },
    { session: h.session },
  );
  await expect(h.service.confirm(input)).rejects.toMatchObject({ status: 400 });
  expect(h.users.updateOne).toHaveBeenCalledOnce();
});

it('rejects expired or superseded links and protects privileged accounts', async () => {
  const h = fixture();
  const input = await h.issue();
  h.roles.findOne.mockResolvedValue({ userId: h.id });
  await expect(h.service.confirm(input)).rejects.toMatchObject({ status: 400 });
  h.roles.findOne.mockResolvedValue(null);
  h.stored().expiresAt = new Date(0);
  await expect(h.service.confirm(input)).rejects.toMatchObject({ status: 400 });
  await h.issue();
  await expect(h.service.confirm(input)).rejects.toMatchObject({ status: 400 });
  expect(h.users.updateOne).not.toHaveBeenCalled();
});

it('propagates delivery errors and invalidates the undelivered challenge', async () => {
  const h = fixture();
  h.mail.sendMembershipVerification.mockRejectedValue(new Error('SMTP unavailable'));
  await expect(h.issue()).rejects.toThrow('SMTP unavailable');
  expect(h.stored()).toBeNull();
});
