import { describe, it, expect } from 'vitest';
import { currencyOfNewTravelItem, wasNeverConverted } from '../utils/travelItemAmount.js';
import { receiptTripChange, GREEN_TRAVEL_EXTRA_REASON } from '../utils/receiptTrips.js';
import { extraTravelDates, calculateGreenTravelExtra } from '../utils/greenTravelExtra.js';

describe('the currency of a travel item added by hand', () => {
  it('keeps the currency the participant chose', () => {
    expect(currencyOfNewTravelItem({ modeOfTransport: 'OTHER', currencyOriginal: 'pln' })).toBe('PLN');
    expect(currencyOfNewTravelItem({ modeOfTransport: 'BUS', currencyOriginal: 'EUR' })).toBe('EUR');
  });
  it('is euros when nothing was chosen', () => {
    expect(currencyOfNewTravelItem({ modeOfTransport: 'TRAIN' })).toBe('EUR');
    expect(currencyOfNewTravelItem({ modeOfTransport: 'TRAIN', currencyOriginal: ' ' })).toBe('EUR');
  });
  it('is euros for a car trip by the kilometre, whatever the currency field says', () => {
    expect(currencyOfNewTravelItem({ modeOfTransport: 'CAR', distanceKm: 420, currencyOriginal: 'PLN' })).toBe('EUR');
    // A car cost without a distance (a fuel receipt) keeps its currency
    expect(currencyOfNewTravelItem({ modeOfTransport: 'CAR', currencyOriginal: 'PLN' })).toBe('PLN');
  });
});

describe('an amount in another currency that was never converted', () => {
  const item = { amountOriginal: 219, currencyOriginal: 'PLN', amountEur: 219, exchangeRateOverride: null };
  it('is found when the euros are the same number as the original amount', () => {
    expect(wasNeverConverted(item)).toBe(true);
  });
  it('is not found once it has been converted', () => {
    expect(wasNeverConverted({ ...item, amountEur: 50.5 })).toBe(false);
  });
  it('leaves euros, zero amounts and rates set by the organiser alone', () => {
    expect(wasNeverConverted({ ...item, currencyOriginal: 'EUR' })).toBe(false);
    expect(wasNeverConverted({ ...item, currencyOriginal: null })).toBe(false);
    expect(wasNeverConverted({ ...item, amountOriginal: 0, amountEur: 0 })).toBe(false);
    expect(wasNeverConverted({ ...item, amountOriginal: null })).toBe(false);
    expect(wasNeverConverted({ ...item, exchangeRateOverride: 1 })).toBe(false);
  });
});

describe('a meal or hotel receipt added as a trip', () => {
  const counted = { excludedFromReimbursement: false, exclusionReason: null };
  it('is left out of a green traveller\'s travel costs', () => {
    for (const documentType of ['MEAL_RECEIPT', 'HOTEL_INVOICE']) {
      expect(receiptTripChange(true, { ...counted, documentType })).toEqual({
        excludedFromReimbursement: true,
        exclusionReason: GREEN_TRAVEL_EXTRA_REASON,
      });
    }
  });
  it('stays a travel cost for someone who is not a green traveller', () => {
    expect(receiptTripChange(false, { ...counted, documentType: 'MEAL_RECEIPT' })).toBeNull();
  });
  it('does not touch tickets, parking or trips without a file', () => {
    for (const documentType of ['TRAIN_TICKET', 'FUEL_RECEIPT', 'OTHER', null]) {
      expect(receiptTripChange(true, { ...counted, documentType })).toBeNull();
    }
  });
  it('changes nothing once it is left out', () => {
    expect(receiptTripChange(true, { excludedFromReimbursement: true, exclusionReason: GREEN_TRAVEL_EXTRA_REASON, documentType: 'MEAL_RECEIPT' })).toBeNull();
  });
  it('keeps the reason of a trip left out by the participant or the organiser', () => {
    for (const exclusionReason of ['ORGANISATION', 'HOSTING_ORG_PAID', 'OTHER', null]) {
      expect(receiptTripChange(true, { excludedFromReimbursement: true, exclusionReason, documentType: 'HOTEL_INVOICE' })).toBeNull();
      expect(receiptTripChange(true, { excludedFromReimbursement: true, exclusionReason, documentType: 'TRAIN_TICKET' })).toBeNull();
    }
  });
  it('counts again when the file turns out not to be a receipt, or the traveller is no longer green', () => {
    const leftOut = { excludedFromReimbursement: true, exclusionReason: GREEN_TRAVEL_EXTRA_REASON };
    const back = { excludedFromReimbursement: false, exclusionReason: null };
    expect(receiptTripChange(true, { ...leftOut, documentType: 'TRAIN_TICKET' })).toEqual(back);
    expect(receiptTripChange(true, { ...leftOut, documentType: null })).toEqual(back);
    expect(receiptTripChange(false, { ...leftOut, documentType: 'MEAL_RECEIPT' })).toEqual(back);
  });
  it('is left out again when someone switches it back on', () => {
    expect(receiptTripChange(true, { excludedFromReimbursement: false, exclusionReason: GREEN_TRAVEL_EXTRA_REASON, documentType: 'MEAL_RECEIPT' })).toEqual({
      excludedFromReimbursement: true,
      exclusionReason: GREEN_TRAVEL_EXTRA_REASON,
    });
  });
});

describe('the night after the last project day', () => {
  const day = (d: string) => new Date(`${d}T00:00:00Z`);
  const trip = (departure: string, arrival?: string) => ({ departureDate: day(departure), arrivalDate: arrival ? day(arrival) : null, excludedFromReimbursement: false });
  const start = day('2026-09-06');
  const end = day('2026-09-16');

  it('is an extra night when the journey home starts on the last day and goes on the next day', () => {
    const extra = extraTravelDates([trip('2026-09-05'), trip('2026-09-16'), trip('2026-09-17')], start, end);
    expect(extra.days).toEqual(['2026-09-05', '2026-09-17']);
    expect(extra.nights).toEqual(['2026-09-05', '2026-09-16']);
  });
  it('also for one trip that leaves on the last day and arrives the day after', () => {
    expect(extraTravelDates([trip('2026-09-16', '2026-09-17')], start, end).nights).toEqual(['2026-09-16']);
  });
  it('is not an extra night for someone who is home on the last day', () => {
    expect(extraTravelDates([trip('2026-09-05'), trip('2026-09-16')], start, end).nights).toEqual(['2026-09-05']);
  });
  it('is not an extra night for someone who stays at the project and only leaves the day after', () => {
    expect(extraTravelDates([trip('2026-09-05'), trip('2026-09-17')], start, end).nights).toEqual(['2026-09-05']);
  });
  it('counts a hotel checked into on the last project day', () => {
    const extra = extraTravelDates([trip('2026-09-16'), trip('2026-09-17')], start, end);
    const result = calculateGreenTravelExtra({
      mode: 'RECEIPTS', foodPerDayEur: 20, accommodationPerNightEur: 25, extra, projectStart: start, projectEnd: end,
      receipts: [{ id: 'h', kind: 'ACCOMMODATION', filename: 'hotel.pdf', date: '2026-09-16', amountEur: 50.5 }],
    });
    expect(result.accommodationEur).toBe(25);
    expect(result.notCounted).toEqual([]);
  });
});
