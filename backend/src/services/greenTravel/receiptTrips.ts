/**
 * Keeps meal receipts and hotel invoices out of a green traveller's travel costs
 * (see utils/receiptTrips.ts). Runs before every recalculation of the participant's total,
 * so it also catches a file whose type the AI only knew after the trip was added.
 */
import prisma from '../../utils/prisma.js';
import { getEffectiveLimit } from '../../utils/effectiveLimit.js';
import { receiptTripChange, GREEN_TRAVEL_EXTRA_REASON } from '../../utils/receiptTrips.js';

/** Returns how many trips changed. A participant who has been paid is left as they are. */
export async function keepReceiptsOutOfTravelCosts(participantId: string, actor: 'SYSTEM' | 'SUPPORT' = 'SYSTEM'): Promise<number> {
  const participant = await prisma.participant.findUnique({
    where: { id: participantId },
    include: {
      travelItems: { include: { document: { select: { documentType: true, renamedFilename: true } } } },
      project: { include: { countryLimits: true } },
    },
  });
  if (!participant || participant.status === 'PAID') return 0;

  const isGreen = getEffectiveLimit(participant, participant.project.countryLimits).greenTravel;
  let changed = 0;
  for (const item of participant.travelItems) {
    const change = receiptTripChange(isGreen, {
      excludedFromReimbursement: item.excludedFromReimbursement,
      exclusionReason: item.exclusionReason,
      documentType: item.document?.documentType ?? null,
    });
    if (!change) continue;
    await prisma.travelItem.update({ where: { id: item.id }, data: change });
    if (change.excludedFromReimbursement !== item.excludedFromReimbursement) {
      const what = `${item.fromLocation} → ${item.toLocation}${item.document ? ` (${item.document.renamedFilename})` : ''}`;
      await prisma.changeLogEntry.create({
        data: {
          participantId,
          userType: actor,
          fieldName: 'travelItem.excludedFromReimbursement',
          previousValue: `${what}: ${item.excludedFromReimbursement ? 'left out' : 'counted as a travel cost'}`,
          newValue: change.excludedFromReimbursement
            ? `${what}: left out of the travel costs (a meal or hotel receipt counts with the green travel extra)`
            : `${what}: counted as a travel cost again`,
        },
      });
    }
    changed++;
  }
  return changed;
}

export { GREEN_TRAVEL_EXTRA_REASON };
