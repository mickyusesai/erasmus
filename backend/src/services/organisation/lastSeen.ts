/**
 * When an organisation was last here: signed in and doing something. Super-admin shows it
 * next to the sign-up date, to tell "signed up and never came back" from "busy this week".
 */
import prisma from '../../utils/prisma.js';

/** The day this was first kept. An organisation without a moment has not been back since. */
export const LAST_SEEN_SINCE = '2026-12-11';

/** Not written on every request: a moment at most this old is good enough */
const GOOD_ENOUGH_MS = 10 * 60 * 1000;

export function isWorthRemembering(lastSeenAt: Date | null, now: Date = new Date()): boolean {
  return !lastSeenAt || now.getTime() - lastSeenAt.getTime() > GOOD_ENOUGH_MS;
}

/**
 * Note that the organisation is here now. Never in the way of the request it came with:
 * not waited for, and a failure is only logged.
 */
export function rememberSeen(organisation: { id: string; lastSeenAt: Date | null }, now: Date = new Date()): void {
  if (!isWorthRemembering(organisation.lastSeenAt, now)) return;
  prisma.organisation
    .updateMany({ where: { id: organisation.id }, data: { lastSeenAt: now } })
    .catch((error) => console.error('[last seen] could not be written:', error));
}
