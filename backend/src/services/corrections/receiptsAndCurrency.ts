/**
 * One-time corrections of what three mistakes left behind (run at every start; each one
 * finds nothing once it has done its work). A participant who has been paid is never changed.
 *
 *  1. An amount in another currency that went in as euros (219 PLN counted as €219).
 *  2. A meal receipt or hotel invoice of a green traveller that also counts as a travel cost.
 *  3. A hotel invoice dated by the day it was paid instead of the check-in day (read before
 *     the AI was told to use the check-in day).
 */
import prisma from '../../utils/prisma.js';
import { wasNeverConverted } from '../../utils/travelItemAmount.js';
import { RECEIPT_DOCUMENT_TYPES } from '../../utils/documentKinds.js';
import { convertToEurForParticipant } from '../exchangeRate/index.js';
import { keepReceiptsOutOfTravelCosts } from '../greenTravel/receiptTrips.js';
import { getAiService } from '../ai/index.js';

/** Amounts in another currency that were never converted. Returns the participants that changed. */
export async function convertAmountsNeverConverted(): Promise<string[]> {
  const items = await prisma.travelItem.findMany({
    where: {
      currencyOriginal: { not: 'EUR' },
      exchangeRateOverride: null,
      amountOriginal: { not: null },
      participant: { project: { isPracticeProject: false } },
    },
    select: {
      id: true,
      participantId: true,
      fromLocation: true,
      toLocation: true,
      amountOriginal: true,
      currencyOriginal: true,
      amountEur: true,
      exchangeRateOverride: true,
      purchaseDate: true,
      departureDate: true,
      participant: { select: { status: true } },
    },
  });
  const changed = new Set<string>();
  for (const item of items) {
    if (!wasNeverConverted(item)) continue;
    const label = `${item.fromLocation} → ${item.toLocation}: ${item.amountOriginal} ${item.currencyOriginal}`;
    if (item.participant.status === 'PAID') {
      console.log(`[Startup] ${label} was counted as €${item.amountEur} for participant ${item.participantId}, who has been paid: left as it is`);
      continue;
    }
    // Without a purchase date, the rate of the travel date is used (as everywhere else)
    const amountEur = await convertToEurForParticipant(
      item.participantId,
      item.amountOriginal as number,
      item.currencyOriginal,
      item.purchaseDate ?? item.departureDate
    );
    if (Math.abs(amountEur - (item.amountEur as number)) < 0.005) continue;
    await prisma.$transaction([
      prisma.travelItem.update({ where: { id: item.id }, data: { amountEur } }),
      prisma.changeLogEntry.create({
        data: {
          participantId: item.participantId,
          userType: 'SUPPORT',
          fieldName: 'travelItem.amountEur',
          previousValue: `${label} counted as €${item.amountEur}`,
          newValue: `${label} = €${amountEur} (converted to euros)`,
        },
      }),
    ]);
    changed.add(item.participantId);
    console.log(`[Startup] ${label} was counted as €${item.amountEur}, now €${amountEur} (participant ${item.participantId})`);
  }
  return [...changed];
}

/** Meal and hotel receipts of green travellers that also count as a travel cost. Returns the participants that changed. */
export async function leaveReceiptsOutOfTravelCosts(): Promise<string[]> {
  const items = await prisma.travelItem.findMany({
    where: {
      excludedFromReimbursement: false,
      document: { documentType: { in: [...RECEIPT_DOCUMENT_TYPES] } },
      participant: { status: { not: 'PAID' } },
    },
    select: { participantId: true },
  });
  const changed: string[] = [];
  for (const participantId of new Set(items.map((i) => i.participantId))) {
    // Only green travellers have a green travel extra; for anyone else nothing changes
    if ((await keepReceiptsOutOfTravelCosts(participantId, 'SUPPORT')) > 0) {
      changed.push(participantId);
      console.log(`[Startup] Meal or hotel receipts no longer counted as travel costs for participant ${participantId}`);
    }
  }
  return changed;
}

export async function correctAmountsAndReceipts(): Promise<void> {
  try {
    const participants = new Set([...(await convertAmountsNeverConverted()), ...(await leaveReceiptsOutOfTravelCosts())]);
    for (const participantId of participants) await getAiService().recalculateParticipantSummary(participantId);
    if (participants.size > 0) console.log(`[Startup] Amounts corrected for ${participants.size} participant(s)`);
  } catch (err) {
    console.error('[Startup] Could not correct the amounts and receipts:', err);
  }
}

/** The day the AI was told that a hotel invoice is dated by its check-in day */
export const CHECK_IN_RULE_SINCE = new Date('2026-10-30T00:00:00Z');
/** No more than this many invoices per start, so a start never floods the AI */
const HOTEL_INVOICES_PER_START = 40;

/**
 * Hotel invoices read before the check-in rule are read once more, so the night they are for
 * counts. Invoices the organiser corrected by hand are left alone. Reading an invoice again
 * moves its "read at" past the rule's date, so it is never read a third time.
 */
export async function rereadHotelInvoicesDatedByPayment(): Promise<number> {
  if ((process.env.AI_PROVIDER || '').toLowerCase() === 'mock' || !process.env.ANTHROPIC_API_KEY) return 0;
  const invoices = await prisma.document.findMany({
    where: {
      documentType: 'HOTEL_INVOICE',
      extraction: { is: { correctedByOrganisation: false, updatedAt: { lt: CHECK_IN_RULE_SINCE } } },
      participant: { status: { not: 'PAID' }, project: { isPracticeProject: false } },
    },
    select: { id: true, participantId: true, storedFilePath: true, mimeType: true, renamedFilename: true, extraction: { select: { documentDate: true } } },
    orderBy: { uploadDate: 'asc' },
    take: HOTEL_INVOICES_PER_START,
  });
  if (invoices.length === 0) return 0;

  const { JourneyConsolidationService } = await import('../ai/journeyConsolidationService.js');
  const { extractionContextFor } = await import('../ai/extractionContext.js');
  const { getStorageService } = await import('../storage/index.js');
  const service = new JourneyConsolidationService();
  const storage = getStorageService();
  let read = 0;
  for (const invoice of invoices) {
    try {
      const buffer = await storage.retrieve(invoice.storedFilePath);
      const before = invoice.extraction?.documentDate?.toISOString().slice(0, 10) ?? 'no date';
      await service.extractAndStoreDocumentData(invoice.id, buffer, invoice.mimeType, {
        typeHint: 'HOTEL_INVOICE',
        context: await extractionContextFor(invoice.participantId),
      });
      const after = await prisma.documentExtraction.findUnique({ where: { documentId: invoice.id }, select: { documentDate: true } });
      const now = after?.documentDate?.toISOString().slice(0, 10) ?? 'no date';
      if (now !== before) {
        await prisma.changeLogEntry.create({
          data: {
            participantId: invoice.participantId,
            userType: 'SUPPORT',
            fieldName: 'receipt.date',
            previousValue: `${invoice.renamedFilename}: ${before}`,
            newValue: `${invoice.renamedFilename}: ${now} (hotel invoice read again: the check-in day, not the day it was paid)`,
          },
        });
        console.log(`[Startup] Hotel invoice ${invoice.id}: ${before} → ${now}`);
      }
      read++;
    } catch (err) {
      console.error(`[Startup] Could not read hotel invoice ${invoice.id} again:`, err);
      // Not tried again at the next start: one unreadable file must not be read at every start
      await prisma.documentExtraction.updateMany({ where: { documentId: invoice.id }, data: { updatedAt: new Date() } }).catch(() => undefined);
    }
  }
  console.log(`[Startup] ${read} hotel invoice(s) read again for their check-in day`);
  return read;
}
