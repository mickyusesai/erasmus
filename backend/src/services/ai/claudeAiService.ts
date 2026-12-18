import Anthropic from '@anthropic-ai/sdk';
import {
  TravelDocumentAiService,
  ExtractedTravelItem,
  ReimbursementValidation,
  MissingItem,
  DocumentType,
  TransportMode,
} from './types.js';
import prisma from '../../utils/prisma.js';
import { keepReceiptsOutOfTravelCosts } from '../greenTravel/receiptTrips.js';
import { getEffectiveLimit } from '../../utils/effectiveLimit.js';
import { normalizeCountryName, sameCountry } from '../../utils/countryName.js';
import { isReceiptDocument } from '../../utils/documentKinds.js';
import { flightHasProof, flightDeclarationsAccepted, linkedDocumentIds } from '../../utils/flightProof.js';
import { tripHasNoPrice, tripPriceTypedIn } from '../../utils/tripPrice.js';
import { bankAccountProblem } from '../../utils/bankAccount.js';
import { recordAiUsage } from './usageLog.js';
import { computePayable } from '../../utils/reimbursementMath.js';
import { otherProjectsForPrompt, type OtherProjectOverlap } from '../checks/otherProjects.js';
import { convertToEur as convertWithInforEuro } from '../exchangeRate/index.js';
import { PRACTICE_AI_NOTE } from '../organisation/practice/content.js';

/**
 * Reimbursement checks used when an Anthropic key is configured: submission validation,
 * summary recalculation and currency conversion. Reading documents and building trips
 * lives in journeyConsolidationService; the AI review is generateParticipantReview below.
 */
export class ClaudeAiService implements TravelDocumentAiService {
  // Exchange rates (EUR base) - in production, use a real API
  private exchangeRates: Record<string, number> = {
    EUR: 1.0,
    USD: 0.92,
    GBP: 1.17,
    PLN: 0.23,
    CZK: 0.041,
    HUF: 0.0026,
    RON: 0.20,
    BGN: 0.51,
    SEK: 0.088,
    DKK: 0.13,
    NOK: 0.085,
    CHF: 1.05,
  };

  generateFilename(
    documentType: DocumentType,
    extractedData: Partial<ExtractedTravelItem>,
    originalFilename: string
  ): string {
    const date = extractedData.departureDate
      ? new Date(extractedData.departureDate).toISOString().split('T')[0].replace(/-/g, ' ')
      : new Date().toISOString().split('T')[0].replace(/-/g, ' ');

    const from = extractedData.fromLocation || 'Origin';
    const to = extractedData.toLocation || 'Destination';

    const typeLabels: Record<DocumentType, string> = {
      FLIGHT_INVOICE: 'flight invoice',
      FLIGHT_BOARDING_PASS: 'boarding pass',
      AIRLINE_DECLARATION: 'airline declaration',
      TRAIN_TICKET: 'train ticket',
      BUS_TICKET: 'bus ticket',
      FUEL_RECEIPT: 'fuel receipt',
      GREEN_TRAVEL_DECLARATION: 'green travel declaration',
      HOTEL_INVOICE: 'hotel invoice',
      MEAL_RECEIPT: 'meal receipt',
      BANK_TRANSACTION: 'bank transaction',
      LUGGAGE_INVOICE: 'luggage invoice',
      INTERRAIL_PASS: 'interrail pass',
      OTHER: 'document',
    };

    const extension = originalFilename.split('.').pop() || 'pdf';
    const typeLabel = typeLabels[documentType];

    return `${date} ${from} ${to} ${typeLabel}.${extension}`;
  }

  async validateReimbursement(participantId: string): Promise<ReimbursementValidation> {
    const participant = await prisma.participant.findUnique({
      where: { id: participantId },
      include: {
        documents: true,
        travelItems: true,
        declarationsOnHonor: true,
        declarationsOfTravel: true,
        project: { select: { requireAirlineDeclaration: true } },
      },
    });

    if (!participant) {
      return {
        isComplete: false,
        missingItems: [{ type: 'data', description: 'Participant not found' }],
        warnings: [],
        aiCheckPassed: false,
      };
    }

    // If participant opted out of reimbursement, skip all validation
    if (participant.noReimbursement) {
      return {
        isComplete: true,
        missingItems: [],
        warnings: [],
        aiCheckPassed: true,
      };
    }

    const missingItems: MissingItem[] = [];
    const warnings: string[] = [];

    // Check for bank details (an IBAN must add up; other account numbers must look like one)
    if (!participant.bankAccountIban) {
      missingItems.push({
        type: 'field',
        description: 'Bank account IBAN is required',
      });
    } else {
      const problem = bankAccountProblem(participant.bankAccountIban);
      if (problem) missingItems.push({ type: 'field', description: `Bank account: ${problem}` });
    }

    if (!participant.bankAccountHolderName) {
      missingItems.push({
        type: 'field',
        description: 'Bank account holder name is required',
      });
    }

    // Check travel items have required data
    for (const item of participant.travelItems) {
      // Excluded items (e.g. paid by the hosting organisation) are not claimed,
      // so they must not block submission.
      if (item.excludedFromReimbursement) continue;

      const route =
        item.fromLocation && item.toLocation ? ` (${item.fromLocation} → ${item.toLocation})` : '';

      if (!item.fromLocation || !item.toLocation) {
        missingItems.push({
          type: 'data',
          description: `Travel item missing locations`,
          travelItemId: item.id,
        });
      }

      if (!item.departureDate) {
        missingItems.push({
          type: 'data',
          description: `Travel item missing departure date${route}`,
          travelItemId: item.id,
        });
      }

      if (item.amountOriginal === null || item.amountOriginal === undefined) {
        missingItems.push({
          type: 'data',
          description: `Travel item missing amount${route}`,
          travelItemId: item.id,
        });
      }

      // Check for boarding pass if flight. A declaration from the airline counts as a
      // boarding pass; a declaration on honour only counts when the project accepts it.
      if (item.modeOfTransport === TransportMode.PLANE) {
        const declarationsAccepted = flightDeclarationsAccepted(participant.project);
        const hasBoardingPass = flightHasProof(item, participant.documents, !declarationsAccepted);
        const hasDeclarationOnHonor = declarationsAccepted && participant.declarationsOnHonor.some(
          (dec: { missingDocumentType: string }) => dec.missingDocumentType === DocumentType.FLIGHT_BOARDING_PASS
        );
        const hasDeclarationOfTravel = declarationsAccepted && participant.declarationsOfTravel.some(
          (dec: { travelItemId: string | null }) => dec.travelItemId === item.id
        );

        if (!hasBoardingPass && !hasDeclarationOnHonor && !hasDeclarationOfTravel) {
          missingItems.push({
            type: 'document',
            description: declarationsAccepted
              ? `Boarding pass or declaration on honor required for flight${route}`
              : `Boarding pass or declaration from the airline required for flight${route}`,
            documentType: DocumentType.FLIGHT_BOARDING_PASS,
            travelItemId: item.id,
          });
        }
      }

      // Check for invoice/ticket for flights.
      // A bank transaction proving the payment, or a signed declaration on honour
      // for the missing invoice, is accepted as well.
      if (item.modeOfTransport === TransportMode.PLANE) {
        const hasInvoice = participant.documents.some(
          (doc: { documentType: string }) =>
            doc.documentType === DocumentType.FLIGHT_INVOICE ||
            doc.documentType === DocumentType.BANK_TRANSACTION
        );
        const hasInvoiceDeclaration = participant.declarationsOnHonor.some(
          (dec: { missingDocumentType: string }) => dec.missingDocumentType === DocumentType.FLIGHT_INVOICE
        );
        if (!hasInvoice && !hasInvoiceDeclaration) {
          missingItems.push({
            type: 'document',
            description: 'Flight invoice or booking confirmation required',
            documentType: DocumentType.FLIGHT_INVOICE,
          });
        }
      }

      // The exchange rate needs a date: the purchase date, otherwise the travel date
      if (item.currencyOriginal !== 'EUR' && !item.purchaseDate && !item.departureDate) {
        warnings.push(
          `Travel item with ${item.currencyOriginal} currency has no purchase or travel date for the exchange rate`
        );
      }
    }

    // Check if at least one travel item exists
    if (participant.travelItems.length === 0) {
      missingItems.push({
        type: 'data',
        description: 'At least one travel item is required',
      });
    }

    // Check if at least one document exists
    if (participant.documents.length === 0) {
      missingItems.push({
        type: 'document',
        description: 'At least one travel document is required',
      });
    }

    const isComplete = missingItems.length === 0;
    const aiCheckPassed = isComplete && warnings.length === 0;

    return {
      isComplete,
      missingItems,
      warnings,
      aiCheckPassed,
    };
  }

  async recalculateParticipantSummary(participantId: string): Promise<void> {
    // A meal or hotel receipt added as a trip counts with the green travel extra, not twice
    await keepReceiptsOutOfTravelCosts(participantId);

    const participant = await prisma.participant.findUnique({
      where: { id: participantId },
      include: {
        travelItems: true,
        project: {
          include: {
            countryLimits: true,
          },
        },
      },
    });

    if (!participant) {
      throw new Error('Participant not found');
    }

    // Calculate total EUR (only count items with known amounts, exclude items marked as excluded)
    let totalEur = 0;
    for (const item of participant.travelItems) {
      if (!item.excludedFromReimbursement && item.amountEur !== null) {
        totalEur += item.amountEur;
        if (item.luggageAmountEur !== null && item.luggageAmountEur !== undefined) {
          totalEur += item.luggageAmountEur;
        }
      }
    }

    // Applicable maximum: individual override, else the participant's country limit
    const maxReimbursementAllowed = getEffectiveLimit(participant, participant.project.countryLimits).maxReimbursement;

    // If any travel item is a multi-person booking, do not apply the per-person cap
    const hasMultiPersonBooking = participant.travelItems.some(
      (item) => item.numberOfPassengers !== null && item.numberOfPassengers > 1
    );

    // Organiser-decided green travel extra (food + accommodation), paid on top of the cap
    const greenTravelExtraEur =
      Math.round(((participant.greenTravelFoodEur ?? 0) + (participant.greenTravelAccommodationEur ?? 0)) * 100) / 100;

    // Single shared formula (see utils/reimbursementMath.ts). Nothing is paid to a participant
    // who doesn't need reimbursement; the trips still add up to the total for the record.
    const amountToReimburse = participant.noReimbursement
      ? 0
      : computePayable({
          travelEur: totalEur,
          allowanceInsideCap: 0,
          allowanceOnTop: greenTravelExtraEur,
          maxReimbursement: maxReimbursementAllowed,
          hasMultiPersonBooking,
        }).total;

    // Validate
    const validation = await this.validateReimbursement(participantId);

    // Upsert reimbursement summary
    await prisma.reimbursementSummary.upsert({
      where: { participantId },
      create: {
        participantId,
        totalEur,
        maxReimbursementAllowed,
        amountToReimburse,
        greenTravelExtraEur,
        aiCheckOk: validation.aiCheckPassed,
      },
      update: {
        totalEur,
        maxReimbursementAllowed,
        amountToReimburse,
        greenTravelExtraEur,
        aiCheckOk: validation.aiCheckPassed,
      },
    });
  }

  async convertToEur(
    amount: number,
    currency: string,
    purchaseDate?: Date
  ): Promise<number> {
    // Use InforEuro service for official EC exchange rates
    try {
      return await convertWithInforEuro(amount, currency, purchaseDate);
    } catch (error) {
      console.error('[Claude AI] Error using InforEuro, falling back to hardcoded rates:', error);

      // Fallback to hardcoded rates if InforEuro fails
      const rate = this.exchangeRates[currency.toUpperCase()];
      if (!rate) {
        console.warn(`[Claude AI] Unknown currency: ${currency}, using 1:1 rate`);
        return amount;
      }

      return Math.round(amount * rate * 100) / 100;
    }
  }
}

export interface ReviewFinding {
  severity: 'critical' | 'important' | 'info';
  message: string;
  category: string;
  travelItemIndex?: number | null;  // 1-based index into travel items array (null = general finding)
}

/**
 * Generate a comprehensive AI review of a participant's reimbursement data.
 * Examines travel items, documents, declarations, changelog, and financial data
 * to produce an actionable checklist for the organisation.
 */
export async function generateParticipantReview(data: {
  participantName: string;
  participantCountry: string;
  detectedHomeCountry: string | null;
  homeCountryConfidence: number | null;
  participantNote: string | null;
  consolidationSummary: string | null;
  projectCountry: string;
  projectStartDate: string;
  projectEndDate: string;
  maxReimbursementForCountry: number;
  greenTravel?: boolean;
  greenTravelExtra?: { foodEur: number | null; accommodationEur: number | null; note: string | null } | null;
  /** Project setting: a declaration on honour is NOT accepted instead of a boarding pass */
  requireAirlineDeclaration?: boolean;
  travelItems: Array<{
    id: string;
    modeOfTransport: string;
    fromLocation: string | null;
    toLocation: string | null;
    departureDate: string | null;
    flightNumber: string | null;
    bookingReference: string | null;
    amountOriginal: number | null;
    currencyOriginal: string | null;
    amountEur: number | null;
    purchaseDate: string | null;
    manuallyEdited: boolean;
    originalAmountFromAi: number | null;
    checked: boolean;
    priceMissing: boolean;
    routeMatchesCountry: boolean | null;
    excludedFromReimbursement: boolean;
    exclusionReason: string | null;
    numberOfPassengers: number | null;
    participantPortion: number | null;
    distanceKm: number | null;
    validationWarnings: string | null;
    documentId: string | null;
    additionalDocumentIds?: string | null;
    luggageDocumentId?: string | null;
    amountIncludedInRoundTrip: boolean;
    luggageAmount: number | null;
    luggageAmountEur: number | null;
    purchaseDateAutoFilled: boolean;
    comment: string | null;
    consolidationNotes: string | null;
  }>;
  documents: Array<{
    id: string;
    documentType: string;
    originalFilename: string;
    extraction?: {
      confidence: number;
      detectedDocumentType: string;
      passengerName: string | null;
      amount: number | null;
      currency: string | null;
      documentDate?: string | null;
      merchantName?: string | null;
    } | null;
    /** Other participants in the project who claimed the same file or receipt */
    sharedWith?: string[];
  }>;
  declarationsOnHonor: Array<{
    missingDocumentType: string;
    description: string;
    reason: string;
  }>;
  declarationsOfTravel: Array<{
    fromPlace: string;
    toPlace: string;
    travelDate: string | null;
    flightNumber: string | null;
    modeOfTransport: string;
  }>;
  changeLogEntries: Array<{
    userType: string;
    fieldName: string;
    previousValue: string | null;
    newValue: string | null;
  }>;
  reimbursementSummary: {
    totalEur: number | null;
    maxReimbursementAllowed: number | null;
    amountToReimburse: number | null;
  } | null;
  bankDetailsComplete: boolean;
  /** The participant ticked "I don't need reimbursement" */
  noReimbursement?: boolean;
  /** The same person's trips in another project of the organisation that clash with these */
  otherProjects?: OtherProjectOverlap[];
  /** The practice project: the files are sample tickets and must be judged like real ones */
  practiceProject?: boolean;
}, usageContext: { participantId?: string; projectId?: string } = {}): Promise<(ReviewFinding & { travelItemId?: string | null; documentIds?: string[] })[]> {
  // One fixed numbering of the travel documents, used in the prompt and to map the answer back
  const travelDocs = data.documents.filter((d) => !isReceiptDocument(d));
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return [{ severity: 'info', message: 'AI review unavailable (API key not configured).', category: 'System' }];
  }

  const client = new Anthropic({ apiKey, maxRetries: 6 });

  // Build rules section from configurable rules
  const { buildRulesPrompt } = await import('./reviewRules.js');
  const rulesSection = buildRulesPrompt({
    participantCountry: data.participantCountry,
    projectCountry: data.projectCountry,
  });

  const prompt = `You are an AI reviewer for an Erasmus+ travel reimbursement system. You review a participant's complete data and produce an actionable checklist for the organisation administrator.

=== CONTEXT (read carefully) ===

PARTICIPANT'S HOME COUNTRY: ${normalizeCountryName(data.participantCountry)} (this is where they live and travel FROM)${normalizeCountryName(data.participantCountry) !== data.participantCountry ? ` — registered in the project as "${data.participantCountry}"; the extra word only marks a green-travel allowance row and is NOT part of the country name. Never flag this as a mismatch.` : ''}
${data.detectedHomeCountry && !sameCountry(data.detectedHomeCountry, data.participantCountry) ? `AI-DETECTED HOME COUNTRY: ${data.detectedHomeCountry} (confidence: ${(data.homeCountryConfidence! * 100).toFixed(0)}%)` : ''}
PARTICIPANT NAME: ${data.participantName}
PROJECT DESTINATION COUNTRY: ${data.projectCountry} (this is where the Erasmus+ project takes place, where participants travel TO)
PROJECT DATES: ${data.projectStartDate} to ${data.projectEndDate}${data.practiceProject ? `\n${PRACTICE_AI_NOTE}` : ''}
${data.participantNote ? `PARTICIPANT'S OWN NOTE: "${data.participantNote}"` : ''}
${data.consolidationSummary ? `\n=== CONSOLIDATION AI NOTES ===\nThe AI that processed the uploaded documents left these notes for you:\n${data.consolidationSummary}\n` : ''}
BANK DETAILS COMPLETE: ${data.bankDetailsComplete ? 'Yes' : 'No'}${data.noReimbursement ? `
DOESN'T NEED REIMBURSEMENT: the participant ticked "I don't need reimbursement", so nothing is paid and no bank details are needed. Do not flag missing bank details or amounts to pay.` : ''}

The typical journey pattern is: participant travels FROM their home country (${normalizeCountryName(data.participantCountry)}) TO the project country (${data.projectCountry}), attends the project, then travels back home.

=== TRAVEL ITEMS (${data.travelItems.length}) ===
${data.travelItems.map((item, i) => {
    const flags = [];
    if (tripPriceTypedIn(item)) {
      // The AI found no price when it built the trips; a person typed one in afterwards
      flags.push(`PRICE TYPED IN BY HAND: the AI found no price in the documents and €${item.amountEur ?? item.amountOriginal} was entered manually — the organisation must compare it with the invoice or booking confirmation (this is an amount change, NOT a missing price)`);
    } else if (item.manuallyEdited) {
      flags.push(`AMOUNT MANUALLY CHANGED by participant: AI detected €${item.originalAmountFromAi}, participant set €${item.amountEur}`);
    }
    if (tripHasNoPrice(item)) flags.push('PRICE IS MISSING');
    // Invoices on this trip that are not (all) counted, e.g. extras bought separately
    if (!item.amountIncludedInRoundTrip && !item.excludedFromReimbursement) {
      const linked = linkedDocumentIds(item)
        .map((id) => data.documents.find((d) => d.id === id))
        .filter((d): d is (typeof data.documents)[number] => !!d);
      // A meal or hotel receipt doesn't prove a journey
      if (linked.length > 0 && linked.every(isReceiptDocument)) {
        flags.push(`ONLY PROOF IS A ${linked.some((d) => d.documentType === 'HOTEL_INVOICE') ? 'HOTEL' : 'MEAL'} RECEIPT: ${linked.map((d) => `"${d.originalFilename}" (${d.documentType === 'HOTEL_INVOICE' ? 'hotel invoice' : 'meal receipt'}${d.extraction?.merchantName ? ` from ${d.extraction.merchantName}` : ''})`).join(', ')} — not a ticket, so this trip has no proof of travel`);
      }
      if (!item.luggageAmount && linked.some((d) => d.documentType === 'LUGGAGE_INVOICE')) {
        flags.push('LUGGAGE/EXTRAS INVOICE NOT COUNTED: a luggage invoice is linked to this trip but no luggage amount is included');
      }
      const priced = linked.filter((d) => ['FLIGHT_INVOICE', 'TRAIN_TICKET', 'BUS_TICKET', 'LUGGAGE_INVOICE'].includes(d.documentType) && d.extraction?.amount != null);
      const amounts = new Set(priced.map((d) => Math.round((d.extraction!.amount as number) * 100)));
      if (!item.luggageAmount && amounts.size > 1) {
        flags.push(`SEVERAL INVOICES WITH DIFFERENT AMOUNTS linked: ${priced.map((d) => `"${d.originalFilename}" ${d.extraction!.amount} ${d.extraction!.currency || ''}`.trim()).join(', ')} — only €${item.amountEur} is counted`);
      }
    }
    if (!item.documentId) flags.push('NO SUPPORTING DOCUMENT LINKED');
    if (item.modeOfTransport === 'PLANE' && !item.flightNumber) flags.push('FLIGHT NUMBER NOT FILLED IN');
    if (item.numberOfPassengers && item.numberOfPassengers > 1) flags.push(`MULTI-PERSON BOOKING: ${item.numberOfPassengers} passengers on this booking (full amount claimed by this participant)`);
    if (item.routeMatchesCountry === false) flags.push('ROUTE MAY NOT MATCH expected home↔project travel pattern');
    if (item.excludedFromReimbursement) {
      flags.push(
        item.exclusionReason === 'HOSTING_ORG_PAID'
          ? 'Participant excluded this from reimbursement: the hosting organisation paid for it'
          : item.exclusionReason === 'ORGANISATION'
            ? 'The ORGANISATION decided not to reimburse this trip — it is not claimed, so do not flag its price or documents'
            : item.exclusionReason === 'GREEN_TRAVEL_EXTRA'
              ? 'This is a meal or hotel receipt, not a trip: it counts with the green travel extra and is NOT claimed as a travel cost — do not flag its price, route or documents'
              : 'Participant excluded this from reimbursement'
      );
    }
    if (item.amountIncludedInRoundTrip) flags.push('Price already counted in outbound round-trip leg');
    if (item.luggageAmount) flags.push(`LUGGAGE FEE of €${item.luggageAmountEur || item.luggageAmount} was added from separate luggage invoice`);
    if (item.purchaseDateAutoFilled) flags.push('No purchase date on the ticket: the exchange rate of the travel date is used — this is normal, do not flag it');
    if (item.distanceKm) flags.push(`Car trip entered by kilometres: ${item.distanceKm} km × the project's car rate. Fuel receipts are only proof here, so no fuel check`);
    return `${i + 1}. [${item.modeOfTransport}] ${item.fromLocation || '?'} → ${item.toLocation || '?'} | Date: ${item.departureDate || '?'}${item.purchaseDate ? ` | Purchase: ${item.purchaseDate}` : ''} | €${item.amountEur ?? 'MISSING'} (${item.currencyOriginal || 'EUR'})${item.flightNumber ? ` | Flight: ${item.flightNumber}` : ''}${item.bookingReference ? ` | Booking: ${item.bookingReference}` : ''}${flags.length > 0 ? '\n     ⚠ ' + flags.join('\n     ⚠ ') : ''}`;
  }).join('\n')}

=== TRAVEL DOCUMENTS (${travelDocs.length}) ===
${travelDocs.map((doc, i) => `${i + 1}. [${doc.documentType}] "${doc.originalFilename}"${doc.extraction ? ` — AI confidence: ${(doc.extraction.confidence * 100).toFixed(0)}%${doc.extraction.passengerName ? `, passenger: ${doc.extraction.passengerName}` : ''}` : ''}${
  doc.documentType === 'FUEL_RECEIPT' && doc.extraction
    ? ` | fuel: ${doc.extraction.amount ?? '?'} ${doc.extraction.currency || ''} on ${doc.extraction.documentDate || '?'}${doc.extraction.merchantName ? ` at ${doc.extraction.merchantName}` : ''}`
    : ''
}${doc.sharedWith?.length ? ` | ALSO CLAIMED BY: ${doc.sharedWith.join(', ')}` : ''}`).join('\n')}
${(() => { const r = data.documents.filter(isReceiptDocument); return r.length > 0 ? `
=== FOOD & ACCOMMODATION RECEIPTS (${r.length}) ===
${r.filter((d) => d.documentType === 'MEAL_RECEIPT').length} meal receipt(s), ${r.filter((d) => d.documentType === 'HOTEL_INVOICE').length} hotel invoice(s). These support the green-travel extra that the organisation decides separately. They are NEVER linked to travel items — do not flag them as unlinked, unused or missing.
` : ''; })()}
${data.otherProjects?.length ? `
=== SAME PERSON IN ANOTHER PROJECT OF THIS ORGANISATION ===
${otherProjectsForPrompt(data.otherProjects)}
` : ''}
=== GREEN TRAVEL ===
${data.greenTravel ? 'This participant is flagged as GREEN TRAVEL (low-emission transport for the main part of the journey).' : 'This participant is NOT flagged as green travel.'}
${data.greenTravelExtra && ((data.greenTravelExtra.foodEur ?? 0) > 0 || (data.greenTravelExtra.accommodationEur ?? 0) > 0)
  ? `The ORGANISATION added a green travel extra on top of the travel maximum: food €${(data.greenTravelExtra.foodEur ?? 0).toFixed(2)}, accommodation €${(data.greenTravelExtra.accommodationEur ?? 0).toFixed(2)}${data.greenTravelExtra.note ? ` (note: "${data.greenTravelExtra.note}")` : ''}. This amount was decided by the organisation — do NOT question it; only mention hotel/meal receipts that look implausible.`
  : 'No green travel extra has been added by the organisation.'}

=== BOARDING PASS PROOF ===
AIRLINE_DECLARATION documents are written confirmations from the airline that the participant took a flight. They are a valid substitute for a boarding pass: never report a flight as missing its boarding pass when an AIRLINE_DECLARATION covers it.
${data.requireAirlineDeclaration
  ? 'PROJECT RULE: this project\'s National Agency does NOT accept a declaration on honour (a Declaration of Travel, or a Declaration on Honor for FLIGHT_BOARDING_PASS) instead of a boarding pass. For every flight that is covered ONLY by such a declaration, create a CRITICAL finding (category "Declaration Not Accepted") saying the participant must provide the boarding pass or a declaration from the airline.'
  : 'Declarations on honour are accepted instead of a missing boarding pass in this project.'}

=== DECLARATIONS OF TRAVEL (${data.declarationsOfTravel.length}) ===
These are SIGNED declarations the participant created to REPLACE missing boarding passes. Each one is a PDF with their signature. The organisation MUST manually verify each declaration is correct (check route, date, flight number match the travel item).
${data.declarationsOfTravel.map((d) => `- ${d.modeOfTransport}: ${d.fromPlace} → ${d.toPlace} on ${d.travelDate || '?'}${d.flightNumber ? ` (flight ${d.flightNumber})` : ''}`).join('\n') || 'None'}

=== DECLARATIONS ON HONOR (${data.declarationsOnHonor.length}) ===
These are sworn statements for other missing documents. The organisation should verify these claims.
${data.declarationsOnHonor.map((d) => `- Missing ${d.missingDocumentType}: "${d.description}" — Reason: "${d.reason}"`).join('\n') || 'None'}

=== CHANGELOG — MANUAL EDITS (${data.changeLogEntries.length} entries) ===
${data.changeLogEntries.slice(0, 30).map((e) => `[${e.userType}] ${e.fieldName}: "${e.previousValue || '(empty)'}" → "${e.newValue || '(empty)'}"`).join('\n') || 'No edits recorded'}

=== YOUR TASK ===

Review ALL the data above and report ONLY findings that actually apply. Go through these checks:

${rulesSection}
=== RESPONSE FORMAT ===

Return a JSON array. Each finding:
- "severity": "critical" | "important" | "info"
- "message": Clear, specific sentence (max 20 words). Mention routes, amounts, flight numbers when relevant.
- "category": Accurate 2-3 word label. Examples: "Declaration Check", "Amount Changed", "Flight Edit", "Missing Price", "No Document", "Route Mismatch", "Shared Booking", "Participant Note", "Bank Details", "Car Distance"
- "travelItemIndex": The 1-based index number of the travel item this finding relates to (from the TRAVEL ITEMS list above), or null if the finding is general / not about a specific travel item.
- "documentIndexes": The 1-based numbers (from the TRAVEL DOCUMENTS list above) of the files this finding is about, e.g. [3, 10] for duplicate or unlinked files; [] when it is not about specific files. The organisation's screen highlights these files.

IMPORTANT RULES:
- ACTIONABILITY TEST (apply this to every potential finding before including it): Ask yourself "What specific action must the organisation take, and do I have concrete evidence of a real problem?" If your only answer is "check" or "verify" with no actual evidence of wrongdoing, do NOT include it.
- ONLY report PROBLEMS or things that need attention. NEVER report things that are fine/correct/matching/within limits.
- Do NOT create findings saying "X is correct" or "X matches" or "X is within limits". The organisation only wants to see issues, not confirmations.
- Examples of what NOT to report: "Home country matches", "Route matches expected pattern", "Bank details complete", "Total within limit", "Travel dates within range", "Document count matches", "Round-trip price counted correctly"
- Use ACCURATE categories — a flight number edit is "Flight Edit", NOT "Price Change"
- Be PRECISE with numbers — 72% is NOT below 70%. Only flag confidence below 70% if it's actually below 70%.
- Do NOT confuse the participant's home country (${data.participantCountry}) with the project country (${data.projectCountry})
- Declaration of Travel = the replacement document EXISTS and needs checking, NOT that something is missing
- NEVER flag bank detail fields (IBAN, BIC, holder name, bank name, address) as manual edits — participants always fill these in themselves
- NEVER create any finding about bank details being entered, cleared, or changed in the changelog — this is always expected participant behavior. This includes findings framed as "verify IBAN is correct" or "confirm bank details" where the ONLY source of concern is changelog activity — changelog evidence alone is NOT a valid reason to flag bank details.
- NEVER create a "Participant Note" finding unless the PARTICIPANT'S OWN NOTE field above actually contains text
- For route matching, use geographic knowledge: match cities to their countries (Chisinau=Moldova, Skopje=North Macedonia, Amsterdam/Eindhoven=Netherlands, etc.)
- numberOfPassengers=1 means ONE person, which is normal. Only flag shared bookings when numberOfPassengers is GREATER than 1.
- The no-document-linked rule ONLY applies to travel items that exist in the TRAVEL ITEMS list. Never apply it to journey legs that are not in the list.
- Do NOT flag name variations that are transliterations of the same name (e.g., Olexandr vs Oleksandr) — these are the same person.
- For round-trip return legs (amountIncludedInRoundTrip=true), NEVER create any finding — a €0 price on the return leg is correct expected behavior.
- For luggage fees, create exactly ONE informational finding. Do NOT create additional "Amount Check", "Invoice Check", or similar findings about the same booking amounts.
- Do NOT flag document type misclassifications (e.g., a bus ticket stored as TRAIN_TICKET) — the type is assigned during upload and cannot be changed by the organisation, making this unactionable.
- If everything is fine, pick ONE of these messages at random (vary your choice for each participant — never pick the same one twice in a row): "Everything looks perfect! Nothing to review here — go grab a coffee!", "Flawless submission! All documents check out. Time for a well-deserved break!", "All clear! This participant has their travel docs in perfect order. Gold star!", "Spotless! Every document, route, and amount checks out. Enjoy the free time!", "Nothing to flag here — this reimbursement is as clean as it gets!", "A+ submission! All checks passed with flying colors. You can skip to the next one!", "Zero issues found. This participant deserves an award for organisation!", "Everything matches perfectly. We checked twice — still perfect!". Return it as: [{"severity":"info","message":"<your chosen message>","category":"All Clear"}]
- Maximum 12 findings, prioritize critical > important > info
- travelItemIndex MUST be a valid 1-based index from the TRAVEL ITEMS list, or null. Do NOT guess.
- In "message", refer to files by their file name in quotes (e.g. "bagaglio volo andata.jpeg"), never as "Doc 3" or "Documents 3 and 10" — the organisation does not see your numbering
- Return ONLY the JSON array`;

  try {
    const startedAt = Date.now();
    const response = await (client.messages.create as Function)({
      model: 'claude-sonnet-4-6',
      max_tokens: 10000,
      thinking: { type: 'enabled', budget_tokens: 8000 },
      messages: [{ role: 'user', content: prompt }],
    });
    void recordAiUsage('REVIEW', response as Anthropic.Message, { ...usageContext, startedAt });

    // Extended thinking returns multiple content blocks; find the text block for JSON
    const textBlock = (response.content as Array<{ type: string; text?: string }>).find(
      (b) => b.type === 'text',
    );
    const text = textBlock?.text?.trim() ?? '[]';

    // Parse JSON from response (handle potential markdown wrapping)
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      return [{ severity: 'info', message: 'Unable to parse AI review response.', category: 'System' }];
    }

    const rawFindings: Array<ReviewFinding & { travelItemIndex?: number | null; documentIndexes?: unknown }> = JSON.parse(jsonMatch[0]);
    // Map travelItemIndex (1-based) to travelItemId, then strip the index
    const findings: (ReviewFinding & { travelItemId?: string | null; documentIds?: string[] })[] = rawFindings
      .filter((f) => f.severity && f.message && f.category)
      .map((f) => {
        let travelItemId: string | null = null;
        if (f.travelItemIndex != null && f.travelItemIndex >= 1 && f.travelItemIndex <= data.travelItems.length) {
          travelItemId = data.travelItems[f.travelItemIndex - 1].id;
        }
        const documentIds = (Array.isArray(f.documentIndexes) ? f.documentIndexes : [])
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= travelDocs.length)
          .map((n) => travelDocs[n - 1].id);
        return {
          severity: f.severity,
          message: f.message,
          category: f.category,
          travelItemId,
          documentIds: [...new Set(documentIds)],
        };
      })
      // "No Document" findings must reference a real travel item — never an inferred/missing leg
      .filter((f) => !(f.category === 'No Document' && f.travelItemId === null))
      // "Low Confidence" findings must only appear when a document actually has confidence < 0.70
      .filter((f) => {
        if (f.category !== 'Low Confidence') return true;
        // Extract all percentages from the message and verify at least one is genuinely < 70
        const pcts = [...f.message.matchAll(/(\d+(?:\.\d+)?)%/g)].map((m) => parseFloat(m[1]));
        return pcts.length === 0 || pcts.some((p) => p < 70);
      });
    return findings;
  } catch (error) {
    console.error('[AI Review] Failed to generate participant review:', error);
    return [{ severity: 'info', message: 'Unable to generate review at this time.', category: 'System' }];
  }
}
