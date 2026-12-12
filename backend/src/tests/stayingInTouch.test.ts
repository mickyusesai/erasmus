import { describe, it, expect } from 'vitest';
import {
  onboardingReminderHtml,
  onboardingReminderSubject,
  onboardingReminderText,
  welcomeHtml,
  welcomeSubject,
  welcomeText,
} from '../services/email/templates.js';
import { REMINDER_SINCE, reminderAge, reminderWords, type ReminderCandidate } from '../services/organisation/onboardingReminder.js';
import { gettingStarted, type ProjectProgress } from '../services/organisation/onboarding.js';
import { progressStage } from '../services/organisation/progress.js';
import { isWorthRemembering } from '../services/organisation/lastSeen.js';
import { cleanSignUpSource } from '../services/organisation/signUpSource.js';
import { generateSuperAdminToken, verifyToken } from '../middleware/auth.js';
import jwt from 'jsonwebtoken';

const DAY = 24 * 60 * 60 * 1000;

describe('the welcome email', () => {
  const details = { organisationName: 'Youth Bridge', firstName: 'Marija', loginUrl: 'https://app.example/org/dashboard' };

  it('greets the person who signed up by their first name', () => {
    expect(welcomeSubject('Marija')).toBe('Welcome to EasyReimburse, Marija');
    expect(welcomeText(details)).toMatch(/^Hi Marija,/);
    expect(welcomeHtml(details)).toContain('Hi Marija,');
  });

  it('works without a first name', () => {
    expect(welcomeSubject(null)).toBe('Welcome to EasyReimburse');
    expect(welcomeText({ ...details, firstName: '  ' })).toMatch(/^Hi,/);
  });

  it('has one button, points at the practice project and the free first project', () => {
    const html = welcomeHtml(details);
    expect(html.match(/<a href="https:\/\/app\.example\/org\/dashboard"/g)).toHaveLength(1);
    expect(html).toContain('practice project');
    expect(html).toContain('free for up to 10 participants');
    expect(welcomeText(details)).toContain('Open EasyReimburse: https://app.example/org/dashboard');
  });

  it('invites a reply instead of forbidding it', () => {
    expect(welcomeHtml(details)).toContain('You can reply to this email');
    expect(welcomeHtml(details)).not.toContain('do not reply');
    expect(welcomeText(details)).toContain('Just reply to this email');
  });

  it('shows a name as text, whatever is in it', () => {
    const html = welcomeHtml({ ...details, organisationName: 'Bridge <b>&</b> Co', firstName: '<i>Ann</i>' });
    expect(html).toContain('Bridge &lt;b&gt;&amp;&lt;/b&gt; Co');
    expect(html).toContain('&lt;i&gt;Ann&lt;/i&gt;');
  });
});

describe('the one reminder', () => {
  const org = (over: Partial<ReminderCandidate> = {}): ReminderCandidate => ({
    createdAt: new Date(REMINDER_SINCE.getTime() + DAY),
    onboardingReminderSentAt: null,
    isTestAccount: false,
    isActive: true,
    ...over,
  });
  const after = (days: number) => new Date(REMINDER_SINCE.getTime() + DAY + days * DAY);

  it('is due three days after signing up, not before', () => {
    expect(reminderAge(org(), after(2.9))).toBe(false);
    expect(reminderAge(org(), after(3))).toBe(true);
    expect(reminderAge(org(), after(10))).toBe(true);
  });

  it('is not sent any more after two weeks: by then it is no reminder', () => {
    expect(reminderAge(org(), after(14))).toBe(false);
  });

  it('is sent once', () => {
    expect(reminderAge(org({ onboardingReminderSentAt: after(3) }), after(5))).toBe(false);
  });

  it('never goes to organisations from before it existed, the test account or a closed account', () => {
    expect(reminderAge(org({ createdAt: new Date(REMINDER_SINCE.getTime() - DAY) }), new Date(REMINDER_SINCE.getTime() + 3 * DAY))).toBe(false);
    expect(reminderAge(org({ isTestAccount: true }), after(4))).toBe(false);
    expect(reminderAge(org({ isActive: false }), after(4))).toBe(false);
  });

  const project = (over: Partial<ProjectProgress> = {}): ProjectProgress => ({
    id: 'p1',
    name: 'Bridges',
    country: 'Italy',
    isTestProject: true,
    createdAt: new Date('2026-11-25T10:00:00Z'),
    participants: [],
    limits: [],
    ...over,
  });

  it('says where the organisation is', () => {
    expect(reminderWords(gettingStarted([]), null)!.where).toContain('You have not set up a project yet');
    expect(reminderWords(gettingStarted([project()]), 'Bridges')).toMatchObject({ button: 'Add the participants' });
    expect(reminderWords(gettingStarted([project()]), 'Bridges')!.where).toContain('"Bridges" is waiting for its participants');
    const withPeople = project({ participants: [{ country: 'Italy', invited: false }] });
    expect(reminderWords(gettingStarted([withPeople]), 'Bridges')).toMatchObject({ button: 'Set the amounts' });
    expect(reminderWords(gettingStarted([project({ ...withPeople, limits: [{ country: 'Italy', max: 275 }] })]), 'Bridges')).toMatchObject({ button: 'Send the invitations' });
  });

  it('is not needed once somebody was invited, or the invitations are planned', () => {
    const invited = project({ participants: [{ country: 'Italy', invited: true }], limits: [{ country: 'Italy', max: 275 }] });
    expect(reminderWords(gettingStarted([invited]), 'Bridges')).toBeNull();
    const planned = project({ participants: [{ country: 'Italy', invited: false }], limits: [{ country: 'Italy', max: 275 }], invitationsPlanned: true });
    expect(reminderWords(gettingStarted([planned]), 'Bridges')).toBeNull();
  });

  it('reads as a note from a person, with one button and the promise that it is the only one', () => {
    const details = { organisationName: 'Youth Bridge', firstName: 'Marija', loginUrl: 'https://app.example/org/dashboard', where: 'Your project "Bridges" is ready.', button: 'Send the invitations' };
    expect(onboardingReminderSubject('Marija')).toBe('Marija, shall I help you get started?');
    expect(onboardingReminderSubject(null)).toBe('Shall I help you get started with EasyReimburse?');
    const text = onboardingReminderText(details);
    expect(text).toContain('Hi Marija,');
    expect(text).toContain('Your project "Bridges" is ready.');
    expect(text).toContain('Send the invitations: https://app.example/org/dashboard');
    expect(text).toContain('This is the only reminder you will get.');
    const html = onboardingReminderHtml(details);
    expect(html.match(/<a href="https:\/\/app\.example\/org\/dashboard"/g)).toHaveLength(1);
    expect(html).toContain('Your project &quot;Bridges&quot; is ready.');
    expect(html).not.toContain('do not reply');
  });
});

describe('how far an organisation has come', () => {
  it('is the furthest point it reached with its own projects', () => {
    expect(progressStage({ projects: 0, participants: 0, invited: 0, submitted: 0 })).toBe('SIGNED_UP');
    expect(progressStage({ projects: 1, participants: 0, invited: 0, submitted: 0 })).toBe('PROJECT');
    expect(progressStage({ projects: 1, participants: 8, invited: 0, submitted: 0 })).toBe('PARTICIPANTS');
    expect(progressStage({ projects: 1, participants: 8, invited: 8, submitted: 0 })).toBe('INVITED');
    expect(progressStage({ projects: 2, participants: 30, invited: 30, submitted: 4 })).toBe('SUBMISSION');
  });
});

describe('when an organisation was last here', () => {
  const now = new Date('2026-12-11T12:00:00Z');

  it('is written the first time, and again once the moment kept is more than ten minutes old', () => {
    expect(isWorthRemembering(null, now)).toBe(true);
    expect(isWorthRemembering(new Date(now.getTime() - 60 * 1000), now)).toBe(false);
    expect(isWorthRemembering(new Date(now.getTime() - 11 * 60 * 1000), now)).toBe(true);
  });
});

describe('a super-admin login', () => {
  it('lasts thirty days', () => {
    process.env.JWT_SECRET ??= 'test-secret';
    const token = generateSuperAdminToken({ id: 'admin-1', email: 'admin@example.test' } as never);
    const { exp, iat } = jwt.decode(token) as { exp: number; iat: number };
    expect(exp - iat).toBe(30 * 24 * 60 * 60);
    expect(verifyToken(token)).toMatchObject({ type: 'superadmin', adminId: 'admin-1' });
  });
});

describe('where a sign-up came from', () => {
  const now = new Date('2026-12-12T12:00:00Z');

  it('keeps the tagged link, the linking page and the first page seen', () => {
    expect(
      cleanSignUpSource(
        {
          utmSource: ' Outreach ',
          utmMedium: 'Email',
          utmCampaign: 'IKAB-2026',
          referrer: 'https://easyreimburse.ai/how-it-works?x=1#top',
          landingPage: '/org/register?utm_source=outreach',
          firstSeenAt: '2026-12-10T09:30:00.000Z',
        },
        now
      )
    ).toEqual({
      utmSource: 'outreach',
      utmMedium: 'email',
      utmCampaign: 'IKAB-2026',
      referrer: 'https://easyreimburse.ai/how-it-works',
      landingPage: '/org/register',
      firstSeenAt: '2026-12-10T09:30:00.000Z',
    });
  });

  it('never keeps the query string of the first page, which may hold a magic link', () => {
    expect(cleanSignUpSource({ landingPage: '/reimbursement?token=secret-link' }, now)).toEqual({ landingPage: '/reimbursement' });
  });

  it('leaves out what cannot be read, and is nothing when nothing is left', () => {
    expect(cleanSignUpSource({ utmSource: 42, referrer: 'javascript:alert(1)', landingPage: '//evil.example', firstSeenAt: 'soon', other: 'x' }, now)).toBeNull();
    expect(cleanSignUpSource({ firstSeenAt: '2027-06-01T00:00:00Z', utmSource: 'a\u0000b' }, now)).toEqual({ utmSource: 'a b' });
    expect(cleanSignUpSource('outreach', now)).toBeNull();
    expect(cleanSignUpSource(null, now)).toBeNull();
    expect(cleanSignUpSource(['outreach'], now)).toBeNull();
  });

  it('keeps the page that linked to the website only when it is a page', () => {
    expect(cleanSignUpSource({ websiteReferrer: 'https://www.facebook.com/groups/erasmus?ref=share' }, now)).toEqual({ websiteReferrer: 'https://www.facebook.com/groups/erasmus' });
    expect(cleanSignUpSource({ websiteReferrer: 'javascript:alert(1)' }, now)).toBeNull();
  });

  it('cuts off what is too long', () => {
    expect(cleanSignUpSource({ utmCampaign: 'x'.repeat(500) }, now)?.utmCampaign).toHaveLength(200);
  });
});
