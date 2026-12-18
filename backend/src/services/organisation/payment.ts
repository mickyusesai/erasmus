/**
 * Marking a reimbursement as paid: one participant from their own page, or several at once
 * from the project's list. Either way the participant is told by email (shown instead of sent
 * in the practice project).
 */
import type { Participant, Project, ReimbursementSummary } from '@prisma/client';
import prisma from '../../utils/prisma.js';
import { mailerFor, type Mailer } from '../email/previewEmail.js';
import { projectEmailContext } from '../email/context.js';

type PayableParticipant = Participant & { project: Project; reimbursementSummary: ReimbursementSummary | null };

/**
 * Sets the participant to paid and writes it in the change log; returns the amount.
 * `mail` is the mailer to use (several participants of the practice project share one, so all
 * their emails can be shown together). The email is on its way when this returns; `sent`
 * resolves once it has been handed over.
 */
export async function markAsPaid(participant: PayableParticipant, mail: Mailer = mailerFor(participant.project)): Promise<{ amountEur: number; sent: Promise<unknown> }> {
  const amountEur = participant.reimbursementSummary?.amountToReimburse ?? 0;
  await prisma.$transaction([
    prisma.participant.update({ where: { id: participant.id }, data: { status: 'PAID' } }),
    // A participant without trips may have no summary yet
    prisma.reimbursementSummary.upsert({
      where: { participantId: participant.id },
      create: { participantId: participant.id, paid: true, adminApproved: true },
      update: { paid: true },
    }),
    prisma.changeLogEntry.create({
      data: { participantId: participant.id, userType: 'ADMIN', fieldName: 'status', previousValue: participant.status, newValue: 'PAID' },
    }),
  ]);
  const sent = mail.service
    .sendPaymentNotification(
      participant.email,
      participant.firstName,
      participant.project.name,
      amountEur,
      await projectEmailContext(participant.project, participant.id)
    )
    .catch((err) => console.error('[Email] Failed to send payment notification:', err));
  return { amountEur, sent };
}

export type NotMarkedPaidReason = 'NOT_FOUND' | 'NOT_APPROVED' | 'ALREADY_PAID';

/** Why a participant in a list cannot be marked as paid (null: they can) */
export function whyNotPayable(status: string | null | undefined): NotMarkedPaidReason | null {
  if (!status) return 'NOT_FOUND';
  if (status === 'PAID') return 'ALREADY_PAID';
  if (status !== 'ADMIN_APPROVED') return 'NOT_APPROVED';
  return null;
}
