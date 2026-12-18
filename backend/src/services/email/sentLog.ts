/**
 * Keeps every email sent to a participant, so the organiser can read back what was written
 * and when (the history on the participant's page). An email knows its participant through
 * projectEmailContext(project, participantId); emails to anyone else are not kept.
 */
import prisma from '../../utils/prisma.js';
import type { EmailOptions, EmailResult } from './types.js';

export type SentStatus = 'SENT' | 'FAILED' | 'SHOWN' | 'NOT_SENT';

/** How the email left: sent, failed, shown instead of sent (practice project), or not sent to an example address */
export function sentStatus(result: EmailResult): SentStatus {
  if (!result.success) return 'FAILED';
  if (result.messageId === 'preview-only') return 'SHOWN';
  if (result.messageId === 'not-sent-example-address') return 'NOT_SENT';
  return 'SENT';
}

/** Never throws: an email must not fail because its copy could not be kept */
export async function keepSentEmail(options: EmailOptions, result: EmailResult): Promise<void> {
  if (!options.participantId) return;
  try {
    await prisma.participantEmail.create({
      data: {
        participantId: options.participantId,
        kind: options.kind ?? 'OTHER',
        toEmail: options.to,
        subject: options.subject,
        text: options.text,
        message: options.message ?? null,
        status: sentStatus(result),
      },
    });
  } catch (err) {
    console.error('[Email] Could not keep a copy of the email for the history:', err);
  }
}
