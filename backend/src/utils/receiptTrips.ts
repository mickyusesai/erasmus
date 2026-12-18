/**
 * Meal receipts and hotel invoices are paid through the green travel extra, never as a travel
 * cost. A participant can still add one by hand as a "trip" with the receipt attached; counted
 * there as well, the same receipt would be paid twice. Such a trip stays visible but is left
 * out of the travel costs, for as long as its document is a receipt of a green traveller.
 */
import { isReceiptDocumentType } from './documentKinds.js';

/** Why the trip is left out: its receipt counts with the green travel extra */
export const GREEN_TRAVEL_EXTRA_REASON = 'GREEN_TRAVEL_EXTRA';

export interface ReceiptTripInput {
  excludedFromReimbursement: boolean;
  exclusionReason: string | null;
  /** Type of the document attached to the trip (null: none attached) */
  documentType: string | null;
}

/**
 * What has to change on a trip, or null when it is right as it is.
 * A trip left out for another reason (the participant's or the organiser's own choice) keeps that reason.
 */
export function receiptTripChange(
  isGreenTraveller: boolean,
  item: ReceiptTripInput
): { excludedFromReimbursement: boolean; exclusionReason: string | null } | null {
  const belongsToExtra = isGreenTraveller && isReceiptDocumentType(item.documentType);
  const leftOutForExtra = item.excludedFromReimbursement && item.exclusionReason === GREEN_TRAVEL_EXTRA_REASON;
  if (belongsToExtra && !item.excludedFromReimbursement) {
    return { excludedFromReimbursement: true, exclusionReason: GREEN_TRAVEL_EXTRA_REASON };
  }
  if (!belongsToExtra && leftOutForExtra) {
    return { excludedFromReimbursement: false, exclusionReason: null };
  }
  // Not left out, but still carrying the reason (the participant re-included it and it is no longer a receipt)
  if (!item.excludedFromReimbursement && item.exclusionReason === GREEN_TRAVEL_EXTRA_REASON) {
    return { excludedFromReimbursement: false, exclusionReason: null };
  }
  return null;
}
