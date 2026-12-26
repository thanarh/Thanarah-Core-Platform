export const BILLING_TERMS = ['MONTHLY', 'SEMI_ANNUAL', 'ANNUAL', 'LIFETIME'] as const;
export type BillingTerm = (typeof BILLING_TERMS)[number];

const PRICE_FIELD = {
  MONTHLY: 'priceMinor',
  SEMI_ANNUAL: 'semiAnnualPriceMinor',
  ANNUAL: 'annualPriceMinor',
  LIFETIME: 'lifetimePriceMinor',
} as const;
const MONTHS = { MONTHLY: 1, SEMI_ANNUAL: 6, ANNUAL: 12, LIFETIME: null } as const;

export type TermPrices = Partial<Record<(typeof PRICE_FIELD)[BillingTerm], string | null>>;

export function termPriceMinor(prices: TermPrices, term: BillingTerm): string | null {
  return prices[PRICE_FIELD[term]] ?? null;
}

/** Calendar months, clamped to the last day of a shorter month; null never expires. */
export function addMonths(start: Date, months: number): Date {
  const end = new Date(start);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  end.setUTCDate(Math.min(day, lastDay));
  return end;
}

export function termEndsAt(start: Date, term: BillingTerm): Date | null {
  const months = MONTHS[term];
  return months === null ? null : addMonths(start, months);
}
