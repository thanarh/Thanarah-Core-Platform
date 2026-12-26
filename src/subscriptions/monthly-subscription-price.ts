import { addMonths, type BillingTerm } from './billing-term';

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
    /** The price of the ordered term, or the monthly price for orders without one. */
    priceMinor: string | null;
    term?: BillingTerm;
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
    // Without a term: open-ended bills the monthly price, a dated one must span one month.
    // A term order set its own end date at activation (renewals may span longer).
    (!order.term &&
      subscription.endsAt !== null &&
      !isOneCalendarMonth(subscription.startsAt, subscription.endsAt)) ||
    !order.priceMinor ||
    !/^[1-9]\d{0,11}$/u.test(order.priceMinor)
  )
    return null;
  return { amountMinor: order.priceMinor, currencyCode: 'SAR' };
}

function isOneCalendarMonth(startsAt: Date, endsAt: Date): boolean {
  return endsAt > startsAt && addMonths(startsAt, 1).getTime() === endsAt.getTime();
}
