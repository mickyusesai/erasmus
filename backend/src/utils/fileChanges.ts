/**
 * What changed in a participant's file between two moments: when the organiser gave it back
 * ("reopen") and when it came back. Works on two plain pictures of the file, so it can be
 * tested without a database; services/organisation/reopening.ts takes the pictures.
 */

export interface TripPicture {
  id: string;
  mode: string;
  from: string;
  to: string;
  /** YYYY-MM-DD */
  date: string | null;
  arrivalDate: string | null;
  amountOriginal: number | null;
  currency: string | null;
  amountEur: number | null;
  luggageEur: number | null;
  /** Left out of the reimbursement */
  excluded: boolean;
  flightNumber: string | null;
  bookingReference: string | null;
  distanceKm: number | null;
  /** Names of the files attached to the trip */
  files: string[];
}

export interface FilePicture {
  id: string;
  name: string;
  type: string;
  /** Hash of the content: the same file uploaded again is not a new file */
  hash: string | null;
}

export interface BankPicture {
  iban: string | null;
  holder: string | null;
  bic: string | null;
  bankName: string | null;
  address: string | null;
}

export interface FilePictureOfParticipant {
  trips: TripPicture[];
  files: FilePicture[];
  bank: BankPicture;
  noReimbursement: boolean;
  note: string | null;
  /** Declarations on honour and declarations of travel signed */
  declarations: number;
  travelEur: number;
  greenExtraEur: number;
  toPayEur: number;
}

export type FileChangeKind =
  | 'TRIP_ADDED'
  | 'TRIP_REMOVED'
  | 'TRIP_CHANGED'
  | 'FILE_ADDED'
  | 'FILE_REMOVED'
  | 'FILE_CHANGED'
  | 'BANK_CHANGED'
  | 'AMOUNT_CHANGED'
  | 'OTHER';

export interface FileChange {
  kind: FileChangeKind;
  /** One line that says what it is about, e.g. "Train Warsaw → Riga on 05-09-2026" */
  title: string;
  /** What exactly is different, e.g. "Price: €40.00 → €55.00" */
  details: string[];
  /** For a link to the trip on the page */
  tripId?: string;
  documentId?: string;
}

const MODES: Record<string, string> = { PLANE: 'Flight', TRAIN: 'Train', BUS: 'Bus', CAR: 'Car', FERRY: 'Ferry', OTHER: 'Other' };

const FILE_TYPES: Record<string, string> = {
  FLIGHT_INVOICE: 'flight invoice',
  FLIGHT_BOARDING_PASS: 'boarding pass',
  AIRLINE_DECLARATION: "airline's declaration",
  TRAIN_TICKET: 'train ticket',
  BUS_TICKET: 'bus ticket',
  FUEL_RECEIPT: 'fuel receipt',
  GREEN_TRAVEL_DECLARATION: 'green travel declaration',
  HOTEL_INVOICE: 'hotel invoice',
  MEAL_RECEIPT: 'meal receipt',
  BANK_TRANSACTION: 'bank statement',
  LUGGAGE_INVOICE: 'luggage invoice',
  INTERRAIL_PASS: 'Interrail pass',
  OTHER: 'other file',
};

export const fileTypeInWords = (type: string): string => FILE_TYPES[type] ?? type.toLowerCase().replace(/_/g, ' ');

const day = (date: string | null): string => (date ? `${date.slice(8, 10)}-${date.slice(5, 7)}-${date.slice(0, 4)}` : 'no date');
const euro = (amount: number | null): string => (amount == null ? 'no amount' : `€${amount.toFixed(2)}`);
const money = (amount: number | null, currency: string | null): string =>
  amount == null ? 'no amount' : !currency || currency === 'EUR' ? euro(amount) : `${amount.toFixed(2)} ${currency}`;
const text = (value: string | null): string => (value && value.trim() ? value.trim() : 'empty');
const same = (a: number | null, b: number | null): boolean => (a == null || b == null ? a === b : Math.abs(a - b) < 0.005);

/** Only the last four characters of an account number are ever shown */
export function maskedAccount(iban: string | null): string {
  if (!iban || !iban.trim()) return 'none';
  const clean = iban.replace(/\s+/g, '');
  return clean.length <= 4 ? clean : `…${clean.slice(-4)}`;
}

export function tripInWords(trip: Pick<TripPicture, 'mode' | 'from' | 'to' | 'date'>): string {
  return `${MODES[trip.mode] ?? trip.mode} ${trip.from} → ${trip.to} on ${day(trip.date)}`;
}

function price(trip: TripPicture): string {
  const original = money(trip.amountOriginal, trip.currency);
  const converted = trip.currency && trip.currency !== 'EUR' && trip.amountEur != null ? ` (${euro(trip.amountEur)})` : '';
  return `${original}${converted}`;
}

/** What is different between the same trip before and after */
function tripDifferences(before: TripPicture, after: TripPicture): string[] {
  const details: string[] = [];
  if (before.mode !== after.mode) details.push(`Transport: ${MODES[before.mode] ?? before.mode} → ${MODES[after.mode] ?? after.mode}`);
  if (before.from !== after.from || before.to !== after.to) details.push(`Route: ${before.from} → ${before.to} became ${after.from} → ${after.to}`);
  if (before.date !== after.date) details.push(`Date: ${day(before.date)} → ${day(after.date)}`);
  if (before.arrivalDate !== after.arrivalDate) details.push(`Arrival: ${day(before.arrivalDate)} → ${day(after.arrivalDate)}`);
  if (!same(before.amountOriginal, after.amountOriginal) || (before.currency ?? 'EUR') !== (after.currency ?? 'EUR') || !same(before.amountEur, after.amountEur)) {
    details.push(`Price: ${price(before)} → ${price(after)}`);
  }
  if (!same(before.luggageEur, after.luggageEur)) details.push(`Luggage or extras: ${euro(before.luggageEur ?? 0)} → ${euro(after.luggageEur ?? 0)}`);
  if (before.excluded !== after.excluded) details.push(after.excluded ? 'No longer claimed (left out of the reimbursement)' : 'Claimed again (was left out of the reimbursement)');
  if ((before.flightNumber ?? '') !== (after.flightNumber ?? '')) details.push(`Flight number: ${text(before.flightNumber)} → ${text(after.flightNumber)}`);
  if ((before.bookingReference ?? '') !== (after.bookingReference ?? '')) details.push(`Booking reference: ${text(before.bookingReference)} → ${text(after.bookingReference)}`);
  if (!same(before.distanceKm, after.distanceKm)) details.push(`Distance: ${before.distanceKm ?? 0} km → ${after.distanceKm ?? 0} km`);
  const hadFiles = new Set(before.files);
  const hasFiles = new Set(after.files);
  const attached = after.files.filter((f) => !hadFiles.has(f));
  const detached = before.files.filter((f) => !hasFiles.has(f));
  if (attached.length) details.push(`File attached: ${attached.join(', ')}`);
  if (detached.length) details.push(`File no longer attached: ${detached.join(', ')}`);
  return details;
}

/** Trips rebuilt by the AI get new ids: the same journey on the same day is still the same trip */
const journey = (trip: TripPicture): string => [trip.mode, trip.from.trim().toLowerCase(), trip.to.trim().toLowerCase(), trip.date ?? ''].join('|');

function pair<T extends { id: string }>(before: T[], after: T[], key: (item: T) => string | null): { pairs: [T, T][]; removed: T[]; added: T[] } {
  const pairs: [T, T][] = [];
  const afterById = new Map(after.map((item) => [item.id, item]));
  const matched = new Set<string>();
  let removed: T[] = [];
  for (const item of before) {
    const twin = afterById.get(item.id);
    if (twin) {
      pairs.push([item, twin]);
      matched.add(twin.id);
    } else removed.push(item);
  }
  let added = after.filter((item) => !matched.has(item.id));
  // Second chance: not the same record, but the same thing
  const stillRemoved: T[] = [];
  for (const item of removed) {
    const k = key(item);
    const twin = k == null ? undefined : added.find((candidate) => key(candidate) === k);
    if (twin) {
      pairs.push([item, twin]);
      added = added.filter((candidate) => candidate !== twin);
    } else stillRemoved.push(item);
  }
  removed = stillRemoved;
  return { pairs, removed, added };
}

/** Everything that is different, in the order an organiser would check it: money first */
export function compareFiles(before: FilePictureOfParticipant, after: FilePictureOfParticipant): FileChange[] {
  const changes: FileChange[] = [];

  // Bank details: where the money goes
  const bank: string[] = [];
  if ((before.bank.iban ?? '').replace(/\s+/g, '') !== (after.bank.iban ?? '').replace(/\s+/g, '')) {
    bank.push(`Account number: ${maskedAccount(before.bank.iban)} → ${maskedAccount(after.bank.iban)}`);
  }
  if ((before.bank.holder ?? '') !== (after.bank.holder ?? '')) bank.push(`Account holder: ${text(before.bank.holder)} → ${text(after.bank.holder)}`);
  if ((before.bank.bic ?? '') !== (after.bank.bic ?? '')) bank.push(`BIC: ${text(before.bank.bic)} → ${text(after.bank.bic)}`);
  if ((before.bank.bankName ?? '') !== (after.bank.bankName ?? '')) bank.push(`Bank: ${text(before.bank.bankName)} → ${text(after.bank.bankName)}`);
  if ((before.bank.address ?? '') !== (after.bank.address ?? '')) bank.push(`Address: ${text(before.bank.address)} → ${text(after.bank.address)}`);
  if (bank.length) changes.push({ kind: 'BANK_CHANGED', title: 'Bank or address details', details: bank });

  // Trips
  const trips = pair(before.trips, after.trips, journey);
  for (const trip of trips.added) {
    changes.push({
      kind: 'TRIP_ADDED',
      title: `New trip: ${tripInWords(trip)}`,
      details: [`Price: ${price(trip)}`, ...(trip.files.length ? [`File: ${trip.files.join(', ')}`] : ['No file attached']), ...(trip.excluded ? ['Not claimed (left out of the reimbursement)'] : [])],
      tripId: trip.id,
    });
  }
  for (const trip of trips.removed) {
    changes.push({ kind: 'TRIP_REMOVED', title: `Trip removed: ${tripInWords(trip)}`, details: [`Was: ${price(trip)}`] });
  }
  for (const [was, now] of trips.pairs) {
    const details = tripDifferences(was, now);
    if (details.length) changes.push({ kind: 'TRIP_CHANGED', title: tripInWords(now), details, tripId: now.id });
  }

  // Files
  const files = pair(before.files, after.files, (file) => file.hash);
  for (const file of files.added) {
    changes.push({ kind: 'FILE_ADDED', title: `New file: ${file.name}`, details: [`Read as: ${fileTypeInWords(file.type)}`], documentId: file.id });
  }
  for (const file of files.removed) {
    changes.push({ kind: 'FILE_REMOVED', title: `File removed: ${file.name}`, details: [`Was: ${fileTypeInWords(file.type)}`] });
  }
  for (const [was, now] of files.pairs) {
    if (was.type !== now.type) {
      changes.push({ kind: 'FILE_CHANGED', title: now.name, details: [`Type: ${fileTypeInWords(was.type)} → ${fileTypeInWords(now.type)}`], documentId: now.id });
    }
  }

  // The rest
  const other: string[] = [];
  if (before.noReimbursement !== after.noReimbursement) other.push(after.noReimbursement ? 'Now says no reimbursement is needed' : 'Now asks for a reimbursement (said none was needed)');
  if (before.declarations !== after.declarations) other.push(`Signed declarations: ${before.declarations} → ${after.declarations}`);
  if ((before.note ?? '').trim() !== (after.note ?? '').trim()) other.push(`Note to you: ${text(after.note) === 'empty' ? 'removed' : `"${text(after.note)}"`}`);
  if (other.length) changes.push({ kind: 'OTHER', title: 'Other', details: other });

  // The bottom line, when it moved
  const amounts: string[] = [];
  if (!same(before.travelEur, after.travelEur)) amounts.push(`Travel costs: ${euro(before.travelEur)} → ${euro(after.travelEur)}`);
  if (!same(before.greenExtraEur, after.greenExtraEur)) amounts.push(`Green travel extra: ${euro(before.greenExtraEur)} → ${euro(after.greenExtraEur)}`);
  if (!same(before.toPayEur, after.toPayEur)) amounts.push(`To reimburse: ${euro(before.toPayEur)} → ${euro(after.toPayEur)}`);
  if (amounts.length) changes.unshift({ kind: 'AMOUNT_CHANGED', title: 'Amounts', details: amounts });

  return changes;
}
