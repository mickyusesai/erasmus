/**
 * Giving a file back to the participant ("reopen") and seeing what came back.
 *
 * When the organiser reopens a file, a picture of it is kept (trips, files, bank details,
 * totals). From then on the organiser's page shows what is different from that picture; when
 * the participant submits again, the differences are kept as they were at that moment.
 * A file reopened before this existed has no picture: for those, what the change log recorded
 * since the reopen is shown instead (not as exact).
 */
import type { Prisma, UserType } from '@prisma/client';
import prisma from '../../utils/prisma.js';
import { compareFiles, tripInWords, fileTypeInWords, type FileChange, type FilePictureOfParticipant } from '../../utils/fileChanges.js';

const isoDay = (date: Date | null | undefined): string | null => (date ? date.toISOString().slice(0, 10) : null);

function idsIn(json: string | null): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** The file as it is right now */
export async function pictureOf(participantId: string): Promise<FilePictureOfParticipant> {
  const participant = await prisma.participant.findUniqueOrThrow({
    where: { id: participantId },
    include: {
      travelItems: { orderBy: [{ departureDate: 'asc' }, { createdAt: 'asc' }] },
      documents: { orderBy: [{ uploadDate: 'asc' }, { id: 'asc' }] },
      reimbursementSummary: true,
      _count: { select: { declarationsOnHonor: true, declarationsOfTravel: true } },
    },
  });
  const fileNames = new Map(participant.documents.map((d) => [d.id, d.renamedFilename]));
  const address = [participant.personalAddress, [participant.personalPostalCode, participant.personalCity].filter(Boolean).join(' '), participant.personalCountry]
    .filter((part) => part && part.trim())
    .join(', ');
  return {
    trips: participant.travelItems.map((t) => ({
      id: t.id,
      mode: t.modeOfTransport,
      from: t.fromLocation,
      to: t.toLocation,
      date: isoDay(t.departureDate),
      arrivalDate: isoDay(t.arrivalDate),
      amountOriginal: t.amountOriginal,
      currency: t.currencyOriginal,
      amountEur: t.amountEur,
      luggageEur: t.luggageAmountEur,
      excluded: t.excludedFromReimbursement,
      flightNumber: t.flightNumber,
      bookingReference: t.bookingReference,
      distanceKm: t.distanceKm,
      files: [...new Set([t.documentId, ...idsIn(t.additionalDocumentIds), t.luggageDocumentId])]
        .map((id) => (id ? fileNames.get(id) : undefined))
        .filter((name): name is string => !!name),
    })),
    files: participant.documents.map((d) => ({ id: d.id, name: d.renamedFilename, type: d.documentType, hash: d.contentHash })),
    bank: {
      iban: participant.bankAccountIban,
      holder: participant.bankAccountHolderName,
      bic: participant.bankAccountBic,
      bankName: participant.bankName,
      address: address || null,
    },
    noReimbursement: participant.noReimbursement,
    note: participant.participantNote,
    declarations: participant._count.declarationsOnHonor + participant._count.declarationsOfTravel,
    travelEur: participant.reimbursementSummary?.totalEur ?? 0,
    greenExtraEur: participant.reimbursementSummary?.greenTravelExtraEur ?? 0,
    toPayEur: participant.reimbursementSummary?.amountToReimburse ?? 0,
  };
}

/** Call before the file is changed by the reopen itself (e.g. before trips are cleared) */
export async function keepPictureForReopening(participantId: string, statusBefore: string, message: string, reopenedBy: UserType): Promise<void> {
  try {
    const before = await pictureOf(participantId);
    await prisma.reopening.create({
      data: { participantId, statusBefore, message, reopenedBy, before: before as unknown as Prisma.InputJsonValue },
    });
  } catch (err) {
    // The reopen itself must not fail over its record
    console.error(`[Reopen] Could not keep the file of ${participantId} as it was:`, err);
  }
}

/** The participant submitted again: what is different now is kept as it is at this moment */
export async function noteResubmission(participantId: string): Promise<void> {
  try {
    const open = await prisma.reopening.findFirst({ where: { participantId, resubmittedAt: null }, orderBy: { reopenedAt: 'desc' } });
    if (!open) return;
    const changes = compareFiles(open.before as unknown as FilePictureOfParticipant, await pictureOf(participantId));
    await prisma.reopening.update({
      where: { id: open.id },
      data: { resubmittedAt: new Date(), changes: changes as unknown as Prisma.InputJsonValue },
    });
  } catch (err) {
    console.error(`[Reopen] Could not note what ${participantId} changed:`, err);
  }
}

export interface ReopenedView {
  id: string | null;
  reopenedAt: Date;
  message: string | null;
  /** When the participant submitted again (null: not yet) */
  resubmittedAt: Date | null;
  /**
   * true: compared with the file as it was when it was reopened.
   * false: reopened before that was kept; only what the change log recorded since is known.
   */
  exact: boolean;
  changes: FileChange[];
}

const FIELDS: Record<string, string> = {
  'travelItem.amountOriginal': 'Trip price',
  'travelItem.currencyOriginal': 'Trip currency',
  'travelItem.departureDate': 'Trip date',
  'travelItem.arrivalDate': 'Trip arrival date',
  'travelItem.purchaseDate': 'Trip purchase date',
  'travelItem.fromLocation': 'Trip from',
  'travelItem.toLocation': 'Trip to',
  'travelItem.modeOfTransport': 'Trip transport',
  'travelItem.flightNumber': 'Flight number',
  'travelItem.bookingReference': 'Booking reference',
  'travelItem.companyName': 'Company',
  'travelItem.distanceKm': 'Car distance (km)',
  'travelItem.isDriverCarpool': 'Driver of a shared car',
  'travelItem.excludedFromReimbursement': 'Trip left out of the reimbursement',
  'travelItem.exclusionReason': 'Reason a trip is left out',
  'travelItem.comment': 'Comment on a trip',
  'document.documentType': 'File type',
  bankAccountIban: 'Account number',
  bankAccountHolderName: 'Account holder',
  bankAccountBic: 'BIC',
  bankName: 'Bank',
  personalAddress: 'Address',
  personalCity: 'City',
  personalPostalCode: 'Postal code',
  personalCountry: 'Country',
  participantNote: 'Note to you',
  noReimbursement: 'No reimbursement needed',
  greenTravelDeclaration: 'Green travel declaration',
};
/** Recorded twice or of no use to the organiser */
const NOT_SHOWN = new Set(['travelItem.documentId', 'travelItem.documentLink', 'travelItem.manualPriceChange', 'travelItem.checked', 'travelItem.sortOrder']);

function shortDay(value: string | null): string {
  if (!value) return 'empty';
  const parsed = /^\d{4}-\d{2}-\d{2}/.test(value) || /GMT|\d{4} \d{2}:\d{2}/.test(value) ? new Date(value) : null;
  if (parsed && !Number.isNaN(parsed.getTime())) {
    const iso = parsed.toISOString().slice(0, 10);
    return `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
  }
  return value.trim() === '' || value === 'null' || value === 'undefined' ? 'empty' : value;
}

/** For a file reopened before pictures were kept: what was logged, uploaded and added since */
async function loggedSince(participantId: string, since: Date, until: Date | null): Promise<FileChange[]> {
  const window = { gt: since, ...(until ? { lte: until } : {}) };
  const [entries, documents, trips] = await Promise.all([
    prisma.changeLogEntry.findMany({ where: { participantId, userType: 'PARTICIPANT', changedAt: window }, orderBy: { changedAt: 'asc' } }),
    prisma.document.findMany({ where: { participantId, uploadDate: window }, orderBy: { uploadDate: 'asc' } }),
    prisma.travelItem.findMany({ where: { participantId, createdAt: window }, orderBy: { departureDate: 'asc' } }),
  ]);
  const changes: FileChange[] = [];
  const bank: string[] = [];
  const trip: string[] = [];
  const other: string[] = [];
  for (const entry of entries) {
    if (NOT_SHOWN.has(entry.fieldName)) continue;
    const label = FIELDS[entry.fieldName] ?? entry.fieldName;
    const isAccount = entry.fieldName === 'bankAccountIban';
    // Account numbers are never shown in full
    const line = isAccount ? `${label} changed` : `${label}: ${shortDay(entry.previousValue)} → ${shortDay(entry.newValue)}`;
    if (entry.fieldName.startsWith('bank') || entry.fieldName.startsWith('personal')) bank.push(line);
    else if (entry.fieldName.startsWith('travelItem.')) trip.push(line);
    else other.push(line);
  }
  if (bank.length) changes.push({ kind: 'BANK_CHANGED', title: 'Bank or address details', details: bank });
  for (const t of trips) {
    changes.push({
      kind: 'TRIP_ADDED',
      title: `New trip: ${tripInWords({ mode: t.modeOfTransport, from: t.fromLocation, to: t.toLocation, date: isoDay(t.departureDate) })}`,
      details: [`Price: ${t.amountEur != null ? `€${t.amountEur.toFixed(2)}` : 'no amount'}`],
      tripId: t.id,
    });
  }
  if (trip.length) changes.push({ kind: 'TRIP_CHANGED', title: 'Changes to trips', details: trip });
  for (const d of documents) {
    changes.push({ kind: 'FILE_ADDED', title: `New file: ${d.renamedFilename}`, details: [`Read as: ${fileTypeInWords(d.documentType)}`], documentId: d.id });
  }
  if (other.length) changes.push({ kind: 'OTHER', title: 'Other', details: other });
  return changes;
}

/**
 * The last time this file was reopened and what has changed since, for the organiser's page.
 * null when it was never reopened.
 */
export async function lastReopening(participant: { id: string; status: string; reopenedAt: Date | null; reopenMessage: string | null }): Promise<ReopenedView | null> {
  const round = await prisma.reopening.findFirst({ where: { participantId: participant.id }, orderBy: { reopenedAt: 'desc' } });
  if (round) {
    const changes = round.resubmittedAt
      ? ((round.changes as unknown as FileChange[] | null) ?? [])
      : compareFiles(round.before as unknown as FilePictureOfParticipant, await pictureOf(participant.id));
    return { id: round.id, reopenedAt: round.reopenedAt, message: round.message, resubmittedAt: round.resubmittedAt, exact: true, changes };
  }
  if (!participant.reopenedAt) return null;
  // Reopened before pictures were kept. When it was submitted again is not known either; while
  // the participant is still at it there is no end, otherwise everything since counts.
  return {
    id: null,
    reopenedAt: participant.reopenedAt,
    message: participant.reopenMessage,
    resubmittedAt: null,
    exact: false,
    changes: await loggedSince(participant.id, participant.reopenedAt, null),
  };
}
