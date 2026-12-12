/**
 * Where a visitor came from, noted when they arrive and handed over when they sign up
 * (the server cleans and keeps it: backend/src/services/organisation/signUpSource.ts).
 *
 * - A tagged link (`?utm_source=outreach&utm_campaign=...`) is remembered; a later tagged
 *   link replaces an earlier one.
 * - The page that linked here and the first page seen here are noted once, on the first visit.
 * - Most visitors come through the public website, which passes on its own tagged link and
 *   the page that linked to it (`website_referrer`), so "website" is not all we know.
 * - Never the query string of a page: it may hold a participant's magic link.
 *
 * Remembered in this browser only (people often look first and sign up days later), and
 * forgotten once the sign-up is done. Nothing is sent anywhere before that.
 */
export interface SignUpSource {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  referrer?: string;
  /** The page that linked to the public website, which the website passes on (`website_referrer`) */
  websiteReferrer?: string;
  landingPage?: string;
  firstSeenAt?: string;
}

const KEY = 'sign-up-source';
const TAGS = { utm_source: 'utmSource', utm_medium: 'utmMedium', utm_campaign: 'utmCampaign', utm_content: 'utmContent', utm_term: 'utmTerm' } as const;
/** The public website: a visitor sent on from there came "via the website" */
const WEBSITE = 'easyreimburse.ai';

interface Arrival {
  /** `location.pathname` */
  path: string;
  /** `location.search` */
  search: string;
  /** `location.host` */
  host: string;
  /** `document.referrer` */
  referrer: string;
  now: Date;
}

/** What is remembered after an arrival, given what was remembered before */
export function afterArrival(before: SignUpSource | null, arrival: Arrival): SignUpSource {
  const source: SignUpSource = { ...before };

  if (!before) {
    source.landingPage = arrival.path;
    source.firstSeenAt = arrival.now.toISOString();
    try {
      const from = new URL(arrival.referrer);
      if (from.host !== arrival.host) source.referrer = `${from.origin}${from.pathname}`;
    } catch {
      // No page linked here (typed in, a bookmark, an email program)
    }
  }

  const params = new URLSearchParams(arrival.search);
  // Where the website's visitor came from, noted once (the server checks that it is a page)
  const websiteReferrer = params.get('website_referrer')?.trim().slice(0, 200);
  if (websiteReferrer && !source.websiteReferrer) source.websiteReferrer = websiteReferrer;

  if (params.get('utm_source')?.trim()) {
    for (const [param, key] of Object.entries(TAGS) as [keyof typeof TAGS, (typeof TAGS)[keyof typeof TAGS]][]) {
      const value = params.get(param)?.trim().slice(0, 200);
      if (value) source[key] = value;
      else delete source[key];
    }
  }
  return source;
}

export function rememberedSignUpSource(): SignUpSource | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? (kept as SignUpSource) : null;
  } catch {
    return null;
  }
}

/** Call once when the app starts. Never in the way: a browser that keeps nothing is fine */
export function noteArrival(): void {
  try {
    // The control panel is ours, not a visitor's
    if (window.location.pathname.startsWith('/super-admin')) return;
    const source = afterArrival(rememberedSignUpSource(), {
      path: window.location.pathname,
      search: window.location.search,
      host: window.location.host,
      referrer: document.referrer,
      now: new Date(),
    });
    localStorage.setItem(KEY, JSON.stringify(source));
  } catch {
    // Private window or storage switched off: the sign-up simply has no source
  }
}

export function forgetSignUpSource(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing kept, nothing to forget
  }
}

/** The channel in one word or name, for a list: "outreach", "website", "google.com", "direct" */
export function sourceChannel(source: SignUpSource | null | undefined): string {
  if (!source) return '';
  if (source.utmSource) return source.utmSource;
  // The site that sent them to the website says more than "website" does
  for (const page of [source.websiteReferrer, source.referrer]) {
    if (!page) continue;
    try {
      const host = new URL(page).host.replace(/^www\./, '');
      return host === WEBSITE ? 'website' : host;
    } catch {
      // Falls through to what else is known
    }
  }
  if (source.landingPage?.startsWith('/reimbursement')) return 'was a participant';
  return 'direct';
}

/** The same, with what else the tagged link said: "outreach (campaign ikab, email)" */
export function sourceInWords(source: SignUpSource | null | undefined): string {
  if (!source) return '';
  const channel = sourceChannel(source);
  const more = [source.utmCampaign && `campaign ${source.utmCampaign}`, source.utmContent, source.utmMedium].filter(Boolean);
  // What the channel itself does not say: the site before the website, and the website
  for (const page of [source.websiteReferrer, source.referrer]) {
    const via = page ? sourceChannel({ referrer: page }) : 'direct';
    if (via !== 'direct' && via !== channel && !more.includes(`via ${via}`)) more.push(`via ${via}`);
  }
  return more.length > 0 ? `${channel} (${more.join(', ')})` : channel;
}
