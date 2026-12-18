import { describe, it, expect } from 'vitest';
import { compareFiles, maskedAccount, type FilePictureOfParticipant, type TripPicture } from '../utils/fileChanges.js';
import { sentStatus } from '../services/email/sentLog.js';
import { senderFor } from '../services/email/sender.js';
import { whyNotPayable } from '../services/organisation/payment.js';
import { isApprovedStatus } from '../services/pdf/auditPdfService.js';

const trip = (over: Partial<TripPicture> = {}): TripPicture => ({
  id: 't1', mode: 'TRAIN', from: 'Warsaw', to: 'Riga', date: '2026-09-05', arrivalDate: null,
  amountOriginal: 40, currency: 'EUR', amountEur: 40, luggageEur: null, excluded: false,
  flightNumber: null, bookingReference: null, distanceKm: null, files: ['ticket.pdf'], ...over,
});
const file = (over: Partial<FilePictureOfParticipant> = {}): FilePictureOfParticipant => ({
  trips: [trip()],
  files: [{ id: 'f1', name: 'ticket.pdf', type: 'TRAIN_TICKET', hash: 'aaa' }],
  bank: { iban: 'PL61109010140000071219812874', holder: 'Nora Example', bic: 'WBKPPLPP', bankName: 'Bank', address: 'Street 1, Warsaw' },
  noReimbursement: false, note: null, declarations: 0, travelEur: 40, greenExtraEur: 0, toPayEur: 40, ...over,
});
const kinds = (changes: { kind: string }[]) => changes.map((c) => c.kind);

describe('what changed in a file after it was given back', () => {
  it('is nothing when the file came back as it was', () => {
    expect(compareFiles(file(), file())).toEqual([]);
  });

  it('shows a different price, with the amounts before and after', () => {
    const changes = compareFiles(file(), file({ trips: [trip({ amountOriginal: 55, amountEur: 55 })], travelEur: 55, toPayEur: 55 }));
    expect(kinds(changes)).toEqual(['AMOUNT_CHANGED', 'TRIP_CHANGED']);
    expect(changes[1].title).toBe('Train Warsaw → Riga on 05-09-2026');
    expect(changes[1].details).toEqual(['Price: €40.00 → €55.00']);
    expect(changes[1].tripId).toBe('t1');
    expect(changes[0].details).toEqual(['Travel costs: €40.00 → €55.00', 'To reimburse: €40.00 → €55.00']);
  });

  it('shows another currency with its euros', () => {
    const changes = compareFiles(file(), file({ trips: [trip({ amountOriginal: 219, currency: 'PLN', amountEur: 50.5 })] }));
    expect(changes[0].details).toEqual(['Price: €40.00 → 219.00 PLN (€50.50)']);
  });

  it('shows a new ticket: the trip and the file', () => {
    const after = file({
      trips: [trip(), trip({ id: 't2', mode: 'BUS', from: 'Riga', to: 'Warsaw', date: '2026-09-17', amountOriginal: 25, amountEur: 25, files: ['bus.pdf'] })],
      files: [{ id: 'f1', name: 'ticket.pdf', type: 'TRAIN_TICKET', hash: 'aaa' }, { id: 'f2', name: 'bus.pdf', type: 'BUS_TICKET', hash: 'bbb' }],
    });
    const changes = compareFiles(file(), after);
    expect(kinds(changes)).toEqual(['TRIP_ADDED', 'FILE_ADDED']);
    expect(changes[0].title).toBe('New trip: Bus Riga → Warsaw on 17-09-2026');
    expect(changes[0].details).toEqual(['Price: €25.00', 'File: bus.pdf']);
    expect(changes[1]).toMatchObject({ title: 'New file: bus.pdf', details: ['Read as: bus ticket'], documentId: 'f2' });
  });

  it('shows a trip and a file that were removed', () => {
    const changes = compareFiles(file(), file({ trips: [], files: [] }));
    expect(kinds(changes)).toEqual(['TRIP_REMOVED', 'FILE_REMOVED']);
    expect(changes[0]).toMatchObject({ title: 'Trip removed: Train Warsaw → Riga on 05-09-2026', details: ['Was: €40.00'] });
  });

  it('shows a file attached to or taken off a trip', () => {
    const changes = compareFiles(file(), file({ trips: [trip({ files: ['boarding-pass.pdf'] })] }));
    expect(changes[0].details).toEqual(['File attached: boarding-pass.pdf', 'File no longer attached: ticket.pdf']);
  });

  it('shows dates, route, flight number and a trip that is no longer claimed', () => {
    const changes = compareFiles(file(), file({ trips: [trip({ date: '2026-09-06', to: 'Vilnius', flightNumber: 'XX123', excluded: true })] }));
    expect(changes[0].details).toEqual([
      'Route: Warsaw → Riga became Warsaw → Vilnius',
      'Date: 05-09-2026 → 06-09-2026',
      'No longer claimed (left out of the reimbursement)',
      'Flight number: empty → XX123',
    ]);
  });

  it('puts changed bank details first after the amounts, and never shows an account number in full', () => {
    const changes = compareFiles(file(), file({ bank: { ...file().bank, iban: 'PL27114020040000300201355387', holder: 'Somebody Else' }, toPayEur: 41 }));
    expect(kinds(changes)).toEqual(['AMOUNT_CHANGED', 'BANK_CHANGED']);
    expect(changes[1].details).toEqual(['Account number: …2874 → …5387', 'Account holder: Nora Example → Somebody Else']);
    expect(JSON.stringify(changes)).not.toContain('PL27114020040000300201355387');
  });

  it('does not call an account number changed when only the spaces differ', () => {
    expect(compareFiles(file(), file({ bank: { ...file().bank, iban: 'PL61 1090 1014 0000 0712 1981 2874' } }))).toEqual([]);
  });

  it('knows the same trips again after the AI rebuilt them with new ids', () => {
    const rebuilt = file({ trips: [trip({ id: 'new-id' })] });
    expect(compareFiles(file(), rebuilt)).toEqual([]);
    const repriced = compareFiles(file(), file({ trips: [trip({ id: 'new-id', amountOriginal: 45, amountEur: 45 })] }));
    expect(kinds(repriced)).toEqual(['TRIP_CHANGED']);
  });

  it('knows the same file again when it was uploaded once more', () => {
    const again = file({ files: [{ id: 'f9', name: 'ticket.pdf', type: 'TRAIN_TICKET', hash: 'aaa' }] });
    expect(compareFiles(file(), again)).toEqual([]);
  });

  it('shows a file whose type changed, a new note and a signed declaration', () => {
    const changes = compareFiles(file(), file({ files: [{ id: 'f1', name: 'ticket.pdf', type: 'FLIGHT_BOARDING_PASS', hash: 'aaa' }], note: 'I missed the first train', declarations: 1 }));
    expect(kinds(changes)).toEqual(['FILE_CHANGED', 'OTHER']);
    expect(changes[0].details).toEqual(['Type: train ticket → boarding pass']);
    expect(changes[1].details).toEqual(['Signed declarations: 0 → 1', 'Note to you: "I missed the first train"']);
  });
});

describe('account numbers', () => {
  it('are shown by their last four characters only', () => {
    expect(maskedAccount('PL61 1090 1014 0000 0712 1981 2874')).toBe('…2874');
    expect(maskedAccount(null)).toBe('none');
    expect(maskedAccount('  ')).toBe('none');
  });
});

describe('an email kept in the history', () => {
  it('says how it left', () => {
    expect(sentStatus({ success: true, messageId: 'abc' })).toBe('SENT');
    expect(sentStatus({ success: false, error: 'bounced' })).toBe('FAILED');
    expect(sentStatus({ success: true, messageId: 'preview-only' })).toBe('SHOWN');
    expect(sentStatus({ success: true, messageId: 'not-sent-example-address' })).toBe('NOT_SENT');
  });
  it('carries its participant, what it is about and the organiser\'s own words', () => {
    const ctx = { organisationName: 'Lakeside Youth', replyTo: 'reply@example.test', participantId: 'p1' };
    expect(senderFor(ctx, 'REOPENED', '  Please add your boarding pass  ')).toEqual({
      fromName: 'Lakeside Youth via EasyReimburse', replyTo: 'reply@example.test', participantId: 'p1', kind: 'REOPENED', message: 'Please add your boarding pass',
    });
    expect(senderFor(ctx, 'REMINDER').message).toBeNull();
    expect(senderFor(undefined, 'REMINDER')).toEqual({});
  });
});

describe('marking several as paid', () => {
  it('only takes approved reimbursements', () => {
    expect(whyNotPayable('ADMIN_APPROVED')).toBeNull();
    expect(whyNotPayable('PARTICIPANT_COMPLETE')).toBe('NOT_APPROVED');
    expect(whyNotPayable('DRAFT')).toBe('NOT_APPROVED');
    expect(whyNotPayable('PAID')).toBe('ALREADY_PAID');
    expect(whyNotPayable(undefined)).toBe('NOT_FOUND');
  });
});

describe('the audit file', () => {
  it('is the audit file from approval on, a review copy before', () => {
    expect(isApprovedStatus('ADMIN_APPROVED')).toBe(true);
    expect(isApprovedStatus('PAID')).toBe(true);
    expect(isApprovedStatus('PARTICIPANT_COMPLETE')).toBe(false);
    expect(isApprovedStatus('DRAFT')).toBe(false);
  });
});
