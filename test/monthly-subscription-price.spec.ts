import { describe, expect, it } from 'vitest';
import { resolveMonthlySubscriptionPrice } from '../src/subscriptions/monthly-subscription-price';

const startsAt = new Date('2026-01-31T12:00:00.000Z');
const endsAt = new Date('2026-02-28T12:00:00.000Z');

const input = {
  subscription: {
    id: 'subscription-id',
    tenantId: 'tenant-id',
    planId: 'plan-id',
    startsAt,
    endsAt,
  },
  order: {
    tenantId: 'tenant-id',
    subscriptionId: 'subscription-id',
    planId: 'plan-id',
    status: 'DELIVERED',
    priceMinor: '19900',
  },
};

describe('monthly subscription price', () => {
  it('uses the linked order snapshot for one calendar month only', () => {
    expect(resolveMonthlySubscriptionPrice(input)).toEqual({
      amountMinor: '19900',
      currencyCode: 'SAR',
    });
  });

  it('also bills an open-ended subscription monthly', () => {
    expect(
      resolveMonthlySubscriptionPrice({
        ...input,
        subscription: { ...input.subscription, endsAt: null },
      }),
    ).toEqual({ amountMinor: '19900', currencyCode: 'SAR' });
  });

  it.each([
    ['another tenant', { tenantId: 'other-tenant' }],
    ['another subscription', { subscriptionId: 'other-subscription' }],
    ['another plan', { planId: 'other-plan' }],
    ['an unfinished order', { status: 'SUBMITTED' }],
    ['a missing price', { priceMinor: null }],
    ['an annual period', { subscription: { endsAt: new Date('2027-01-31T12:00:00.000Z') } }],
    ['an unpriced custom plan', { priceMinor: '0' }],
  ])('does not calculate a price for %s', (_label, override) => {
    const subscriptionOverride = 'subscription' in override ? override.subscription : {};
    const orderOverride = 'subscription' in override ? {} : override;
    expect(
      resolveMonthlySubscriptionPrice({
        subscription: { ...input.subscription, ...subscriptionOverride },
        order: { ...input.order, ...orderOverride },
      }),
    ).toBeNull();
  });

  it('bills the price of an ordered term over its own dates, including early renewals', () => {
    expect(
      resolveMonthlySubscriptionPrice({
        subscription: { ...input.subscription, endsAt: new Date('2027-03-15T12:00:00.000Z') },
        order: { ...input.order, priceMinor: '409900', term: 'ANNUAL' },
      }),
    ).toEqual({ amountMinor: '409900', currencyCode: 'SAR' });
  });
});
