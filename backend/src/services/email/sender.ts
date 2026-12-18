import type { EmailOptions, ProjectEmailContext } from './types.js';

/** What an email to a participant is about; shown in the history on the organiser's page */
export type ParticipantEmailKind =
  | 'INVITATION'
  | 'REMINDER'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'PAID'
  | 'REOPENED'
  | 'BANK_DETAILS_CHANGED'
  | 'TRIPS_READY'
  | 'PROJECT_ENDED'
  | 'GREEN_TRAVEL_EXTRA'
  | 'OTHER';

/**
 * Sender display name + Reply-To from the project's organisation, and, for an email to a
 * participant, who it is for and what it is about, so it is kept in their history.
 * `message` is what the organiser wrote themselves in this email, if anything.
 */
export function senderFor(
  ctx?: ProjectEmailContext,
  kind: ParticipantEmailKind = 'OTHER',
  message?: string | null
): Pick<EmailOptions, 'fromName' | 'replyTo' | 'participantId' | 'kind' | 'message'> {
  if (!ctx) return {};
  return {
    fromName: `${ctx.organisationName} via EasyReimburse`,
    replyTo: ctx.replyTo,
    participantId: ctx.participantId,
    kind,
    message: message?.trim() || null,
  };
}
