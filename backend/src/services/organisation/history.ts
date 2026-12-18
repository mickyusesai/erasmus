/**
 * The history between an organiser and one participant, newest first: what was written to
 * them (every email, with the organiser's own words), what they answered, and the steps in
 * between (submitted, reopened, approved, paid). Shown on the organiser's participant page.
 *
 * Emails are kept from the day this was built (services/email/sentLog.ts). Of what happened
 * before, the steps in the change log and the last reopen message are still there, so an
 * older file is not empty.
 */
import prisma from '../../utils/prisma.js';

export type HistoryWho = 'YOU' | 'PARTICIPANT' | 'EASYREIMBURSE';

export interface HistoryEntry {
  id: string;
  at: Date;
  type: 'EMAIL' | 'REPLY' | 'STEP';
  /** SUBMITTED, REOPENED, APPROVED, PAID, INVITATION, REMINDER, … (see ParticipantEmailKind) or REPLY */
  kind: string;
  who: HistoryWho;
  title: string;
  /** The organiser's own words, or the gist of the participant's reply */
  message: string | null;
  /** The email that went with it, to read back in full */
  email: { subject: string; text: string; to: string; status: string } | null;
}

const EMAIL_TITLES: Record<string, { title: string; who: HistoryWho }> = {
  INVITATION: { title: 'Invitation with their personal link', who: 'YOU' },
  REMINDER: { title: 'Reminder to hand in the reimbursement', who: 'YOU' },
  SUBMITTED: { title: 'Confirmation that the reimbursement was received', who: 'EASYREIMBURSE' },
  APPROVED: { title: 'Email: the reimbursement is approved', who: 'YOU' },
  PAID: { title: 'Email: the reimbursement has been paid', who: 'YOU' },
  REOPENED: { title: 'Email: the reimbursement was given back', who: 'YOU' },
  BANK_DETAILS_CHANGED: { title: 'Email: you changed their bank details', who: 'YOU' },
  TRIPS_READY: { title: 'Email: their trips are ready to check', who: 'EASYREIMBURSE' },
  PROJECT_ENDED: { title: 'Email: the project has ended, time to hand in', who: 'EASYREIMBURSE' },
  GREEN_TRAVEL_EXTRA: { title: 'Email: green travel extra', who: 'YOU' },
  OTHER: { title: 'Email', who: 'YOU' },
};

/** A step and the email it sent belong together when they are this close */
const SAME_MOMENT_MS = 2 * 60 * 1000;

interface HistoryInput {
  id: string;
  firstName: string;
  reopenedAt: Date | null;
  reopenMessage: string | null;
  lastMagicLinkSentAt: Date | null;
}

function stepFor(newValue: string | null, firstName: string): { kind: string; title: string; who: HistoryWho } | null {
  if (!newValue) return null;
  if (newValue === 'PARTICIPANT_COMPLETE') return { kind: 'SUBMITTED', title: `${firstName} submitted the reimbursement`, who: 'PARTICIPANT' };
  if (newValue.startsWith('DRAFT (reopened)')) return { kind: 'REOPENED', title: 'You gave the reimbursement back', who: 'YOU' };
  if (newValue === 'ADMIN_APPROVED') return { kind: 'APPROVED', title: 'You approved the reimbursement', who: 'YOU' };
  if (newValue === 'PAID') return { kind: 'PAID', title: 'You marked the reimbursement as paid', who: 'YOU' };
  return null;
}

export async function historyWith(participant: HistoryInput): Promise<HistoryEntry[]> {
  const [emails, replies, steps, reopenings] = await Promise.all([
    prisma.participantEmail.findMany({ where: { participantId: participant.id }, orderBy: { sentAt: 'asc' } }),
    prisma.participantMessage.findMany({ where: { participantId: participant.id }, orderBy: { receivedAt: 'asc' } }),
    prisma.changeLogEntry.findMany({ where: { participantId: participant.id, fieldName: 'status' }, orderBy: { changedAt: 'asc' } }),
    prisma.reopening.findMany({ where: { participantId: participant.id }, orderBy: { reopenedAt: 'asc' } }),
  ]);

  const entries: HistoryEntry[] = [];
  for (const step of steps) {
    const known = stepFor(step.newValue, participant.firstName);
    if (!known) continue;
    let message: string | null = null;
    if (known.kind === 'REOPENED') {
      const round = reopenings.find((r) => Math.abs(r.reopenedAt.getTime() - step.changedAt.getTime()) < SAME_MOMENT_MS);
      // Reopened before the messages were kept: the last one is still on the participant
      const legacy = participant.reopenedAt && Math.abs(participant.reopenedAt.getTime() - step.changedAt.getTime()) < SAME_MOMENT_MS ? participant.reopenMessage : null;
      message = round?.message ?? legacy ?? null;
    }
    entries.push({ id: `step-${step.id}`, at: step.changedAt, type: 'STEP', kind: known.kind, who: known.who, title: known.title, message, email: null });
  }

  for (const email of emails) {
    const copy = { subject: email.subject, text: email.text, to: email.toEmail, status: email.status };
    // The email a step sent is read back with that step, not as a second line
    const step = entries.find((e) => e.type === 'STEP' && e.kind === email.kind && !e.email && Math.abs(e.at.getTime() - email.sentAt.getTime()) < SAME_MOMENT_MS);
    if (step) {
      step.email = copy;
      step.message = step.message ?? email.message;
      continue;
    }
    const known = EMAIL_TITLES[email.kind] ?? EMAIL_TITLES.OTHER;
    entries.push({ id: `email-${email.id}`, at: email.sentAt, type: 'EMAIL', kind: email.kind, who: known.who, title: known.title, message: email.message, email: copy });
  }

  for (const reply of replies) {
    entries.push({
      id: `reply-${reply.id}`,
      at: reply.receivedAt,
      type: 'REPLY',
      kind: 'REPLY',
      who: 'PARTICIPANT',
      title: `${participant.firstName} replied by email`,
      message: reply.aiSummary?.trim() || reply.textBody.trim().slice(0, 400),
      email: { subject: reply.subject ?? '(no subject)', text: reply.textBody, to: '', status: 'RECEIVED' },
    });
  }

  // Before emails were kept: when the personal link last went out is still known
  if (participant.lastMagicLinkSentAt && !emails.some((e) => e.kind === 'INVITATION' || e.kind === 'REMINDER')) {
    entries.push({
      id: 'link-last-sent',
      at: participant.lastMagicLinkSentAt,
      type: 'EMAIL',
      kind: 'INVITATION',
      who: 'YOU',
      title: 'Personal link sent (the last time)',
      message: null,
      email: null,
    });
  }

  return entries.sort((a, b) => b.at.getTime() - a.at.getTime());
}
