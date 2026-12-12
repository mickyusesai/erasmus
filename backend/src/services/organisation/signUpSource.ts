/**
 * Where a new organisation came from: the tagged link it arrived on (utm_source and friends),
 * the page that linked to us, and the first page it saw here. The browser notes this on
 * arrival (in memory, for that visit only) and hands it over at sign-up (frontend/src/utils/signUpSource.ts).
 *
 * It is whatever the browser says, so it is cleaned here before it is kept, and sign-up
 * never fails over it: what cannot be read is left out.
 */
export interface SignUpSource {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  /** The page that linked to us, without its query string */
  referrer?: string;
  /** The page that linked to the public website, as the website passed it on */
  websiteReferrer?: string;
  /** The first page seen here: the path only, never its query string (it may hold a magic link) */
  landingPage?: string;
  /** When the browser first arrived */
  firstSeenAt?: string;
}

/** The day this was first kept: an older organisation has no source on record */
export const SIGN_UP_SOURCE_SINCE = '2026-12-12';

const MAX_LENGTH = 200;
const UTM_KEYS = ['utmSource', 'utmMedium', 'utmCampaign', 'utmContent', 'utmTerm'] as const;
/** Written in small letters, so that "Outreach" and "outreach" are one source */
const SMALL_LETTERS: readonly string[] = ['utmSource', 'utmMedium'];

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_LENGTH);
  return clean || undefined;
}

function pageWithoutQuery(value: unknown): string | undefined {
  const given = text(value);
  if (!given) return undefined;
  try {
    const url = new URL(given);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return `${url.origin}${url.pathname}`.slice(0, MAX_LENGTH);
  } catch {
    return undefined;
  }
}

function pathOnly(value: unknown): string | undefined {
  const given = text(value);
  if (!given || !given.startsWith('/') || given.startsWith('//')) return undefined;
  return given.split(/[?#]/)[0];
}

function moment(value: unknown, now: Date): string | undefined {
  const given = text(value);
  const date = given ? new Date(given) : null;
  if (!date || Number.isNaN(date.getTime())) return undefined;
  // A browser clock may be off, but not by more than a day ahead
  if (date.getTime() > now.getTime() + 24 * 60 * 60 * 1000) return undefined;
  return date.toISOString();
}

/** What may be kept of a source as it was handed in or stored; null when there is nothing */
export function cleanSignUpSource(input: unknown, now: Date = new Date()): SignUpSource | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const given = input as Record<string, unknown>;
  const source: SignUpSource = {};

  for (const key of UTM_KEYS) {
    const value = text(given[key]);
    if (value) source[key] = SMALL_LETTERS.includes(key) ? value.toLowerCase() : value;
  }
  const referrer = pageWithoutQuery(given.referrer);
  if (referrer) source.referrer = referrer;
  const websiteReferrer = pageWithoutQuery(given.websiteReferrer);
  if (websiteReferrer) source.websiteReferrer = websiteReferrer;
  const landingPage = pathOnly(given.landingPage);
  if (landingPage) source.landingPage = landingPage;
  const firstSeenAt = moment(given.firstSeenAt, now);
  if (firstSeenAt) source.firstSeenAt = firstSeenAt;

  return Object.keys(source).length > 0 ? source : null;
}
