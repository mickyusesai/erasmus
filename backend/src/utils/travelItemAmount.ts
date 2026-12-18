/**
 * Amounts of travel items a participant adds by hand.
 *
 * The euros of a travel item are always worked out on the server. An amount typed in another
 * currency once went in as if it were euros (219 PLN counted as €219); the helpers here are what
 * keeps that from happening again and what finds the items it happened to.
 */

/**
 * The currency a hand-added travel item is stored in. A car trip added with its distance is
 * kilometres × the project's rate, which is always euros, whatever the currency field says.
 */
export function currencyOfNewTravelItem(item: {
  modeOfTransport: string;
  distanceKm?: number | null;
  currencyOriginal?: string | null;
}): string {
  if (item.modeOfTransport === 'CAR' && item.distanceKm != null) return 'EUR';
  return (item.currencyOriginal || 'EUR').trim().toUpperCase() || 'EUR';
}

/**
 * True for an amount in another currency that was never converted: the euros are the same
 * number as the original amount. An exchange rate the organiser set for this one item is
 * left alone, and so is an amount of zero.
 */
export function wasNeverConverted(item: {
  amountOriginal: number | null;
  currencyOriginal: string | null;
  amountEur: number | null;
  exchangeRateOverride?: number | null;
}): boolean {
  const currency = (item.currencyOriginal || 'EUR').toUpperCase();
  if (currency === 'EUR') return false;
  if (item.exchangeRateOverride != null) return false;
  if (!item.amountOriginal || item.amountEur == null) return false;
  return Math.abs(item.amountOriginal - item.amountEur) < 0.005;
}
