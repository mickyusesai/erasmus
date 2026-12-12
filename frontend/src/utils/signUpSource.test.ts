import { describe, expect, it } from 'vitest';
import { afterArrival, sourceChannel, sourceInWords } from './signUpSource';

const now = new Date('2026-12-12T10:00:00.000Z');
const arrival = (over: Partial<Parameters<typeof afterArrival>[1]> = {}) => ({ path: '/org/register', search: '', host: 'app.easyreimburse.ai', referrer: '', now, ...over });

describe('noting where a visitor came from', () => {
  it('remembers a tagged link, the linking page and the first page', () => {
    const source = afterArrival(null, arrival({ search: '?utm_source=outreach&utm_medium=email&utm_campaign=ikab', referrer: 'https://easyreimburse.ai/how-it-works?x=1' }));
    expect(source).toEqual({
      landingPage: '/org/register',
      firstSeenAt: '2026-12-12T10:00:00.000Z',
      referrer: 'https://easyreimburse.ai/how-it-works',
      utmSource: 'outreach',
      utmMedium: 'email',
      utmCampaign: 'ikab',
    });
  });

  it('never notes the query string of the first page (a magic link)', () => {
    const source = afterArrival(null, arrival({ path: '/reimbursement', search: '?token=secret-link' }));
    expect(JSON.stringify(source)).not.toContain('secret-link');
    expect(source.landingPage).toBe('/reimbursement');
  });

  it('keeps the first visit on a later one, and does not take our own pages for a referrer', () => {
    const first = afterArrival(null, arrival({ path: '/org/login', referrer: 'https://www.google.com/' }));
    const later = afterArrival(first, arrival({ now: new Date('2026-12-20T10:00:00Z'), referrer: 'https://other.example/' }));
    expect(later).toEqual(first);
    expect(afterArrival(null, arrival({ referrer: 'https://app.easyreimburse.ai/org/login' })).referrer).toBeUndefined();
  });

  it('lets a later tagged link replace an earlier one, whole', () => {
    const first = afterArrival(null, arrival({ search: '?utm_source=newsletter&utm_campaign=autumn&utm_content=button' }));
    const later = afterArrival(first, arrival({ search: '?utm_source=outreach&utm_campaign=ikab' }));
    expect(later).toMatchObject({ utmSource: 'outreach', utmCampaign: 'ikab', firstSeenAt: first.firstSeenAt });
    expect(later.utmContent).toBeUndefined();
    // A link without utm_source is no tagged link
    expect(afterArrival(later, arrival({ search: '?utm_campaign=loose&plan=single' }))).toEqual(later);
  });
});

describe('a visitor sent on by the website', () => {
  it('keeps the page that linked to the website, once', () => {
    const first = afterArrival(null, arrival({ search: '?website_referrer=https%3A%2F%2Fwww.facebook.com%2Fgroups%2Ferasmus', referrer: 'https://easyreimburse.ai/' }));
    expect(first).toMatchObject({ referrer: 'https://easyreimburse.ai/', websiteReferrer: 'https://www.facebook.com/groups/erasmus' });
    expect(afterArrival(first, arrival({ search: '?website_referrer=https%3A%2F%2Fother.example%2F' })).websiteReferrer).toBe('https://www.facebook.com/groups/erasmus');
    expect(sourceChannel(first)).toBe('facebook.com');
    expect(sourceInWords(first)).toBe('facebook.com (via website)');
    // The website opens the app in a new tab without saying where from: still "via website"
    expect(sourceInWords({ websiteReferrer: 'https://www.facebook.com/groups/erasmus' })).toBe('facebook.com (via website)');
    expect(sourceInWords({ utmSource: 'outreach', websiteReferrer: 'https://mail.example/inbox' })).toBe('outreach (via mail.example, via website)');
  });
});

describe('the channel of a sign-up', () => {
  it('is the tag, else the linking site, else direct', () => {
    expect(sourceChannel({ utmSource: 'outreach', referrer: 'https://easyreimburse.ai/' })).toBe('outreach');
    expect(sourceChannel({ referrer: 'https://easyreimburse.ai/how-it-works' })).toBe('website');
    expect(sourceChannel({ referrer: 'https://www.google.com/' })).toBe('google.com');
    expect(sourceChannel({ landingPage: '/org/register' })).toBe('direct');
    expect(sourceChannel(null)).toBe('');
  });

  it('is written out with the campaign', () => {
    expect(sourceInWords({ utmSource: 'outreach', utmCampaign: 'ikab', utmMedium: 'email', referrer: 'https://easyreimburse.ai/' })).toBe('outreach (campaign ikab, email, via website)');
    expect(sourceInWords({ referrer: 'https://easyreimburse.ai/' })).toBe('website');
    expect(sourceInWords(undefined)).toBe('');
  });
});
