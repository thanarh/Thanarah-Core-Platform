export interface MonthlySubscriptionPriceInput {
  subscription: {
    id: string;
    tenantId: string;
    planId: string;
    startsAt: Date;
    endsAt: Date | null;
  };
  order: {
    tenantId: string | null;
    subscriptionId: string | null;
    planId: string | null;
    status: string;
    priceMinor: string | null;
  };
}

export interface MonthlySubscriptionPrice {
  amountMinor: string;
  currencyCode: 'SAR';
}

export function resolveMonthlySubscriptionPrice(
  input: MonthlySubscriptionPriceInput,
): MonthlySubscriptionPrice | null {
  const { subscription, order } = input;
  if (
    order.tenantId !== subscription.tenantId ||
    order.subscriptionId !== subscription.id ||
    order.planId !== subscription.planId ||
    !['ACTIVE', 'DELIVERED'].includes(order.status) ||
    // Open-ended subscriptions bill the ordered monthly price; a dated one must span one month.
    (subscription.endsAt !== null &&
      !isOneCalendarMonth(subscription.startsAt, subscription.endsAt)) ||
    !order.priceMinor ||
    !/^[1-9]\d{0,11}$/u.test(order.priceMinor)
  )
    return null;
  return { amountMinor: order.priceMinor, currencyCode: 'SAR' };
}

function isOneCalendarMonth(startsAt: Date, endsAt: Date): boolean {
  if (endsAt <= startsAt) return false;
  const expected = new Date(startsAt);
  const dayOfMonth = expected.getUTCDate();
  expected.setUTCDate(1);
  expected.setUTCMonth(expected.getUTCMonth() + 1);
  const lastDayOfTargetMonth = new Date(
    Date.UTC(expected.getUTCFullYear(), expected.getUTCMonth() + 1, 0),
  ).getUTCDate();
  expected.setUTCDate(Math.min(dayOfMonth, lastDayOfTargetMonth));
  return expected.getTime() === endsAt.getTime();
}
