import { describe, expect, it } from 'vitest';
import { csvCell, organisationsCsv } from './organisationsCsv';
import type { Organisation } from '../components/superadmin/OrganisationsPanel';

const org: Organisation = {
  id: 'org-1',
  name: 'Youth Bridge, Riga',
  email: 'anna@youthbridge.example',
  contactFirstName: 'Anna',
  projectCredits: 1,
  hasAnnualLicense: false,
  foundingCreditClaimed: false,
  foundingCreditUsed: false,
  isActive: true,
  createdAt: '2026-12-12T09:30:00.000Z',
  lastSeenAt: '2026-12-12T10:00:00.000Z',
  _count: { projects: 1 },
  signUpSource: { utmSource: 'outreach', utmCampaign: 'ikab', referrer: 'https://easyreimburse.ai/', landingPage: '/org/register' },
  cameVia: null,
  progress: {
    practiceSteps: 3,
    projects: 1,
    participants: 12,
    invited: 8,
    submitted: 2,
    purchases: 1,
    paidCents: 9500,
    lastPurchaseAt: '2026-12-12T11:00:00.000Z',
    latestProject: { name: 'Voices "25"', country: 'Latvia', startDate: '2027-01-03T00:00:00.000Z', endDate: '2027-01-10T00:00:00.000Z' },
    reminderSentAt: null,
    stage: 'SUBMISSION',
  },
};

describe('the organisations as a CSV file', () => {
  it('has a heading row and one row per organisation, each with as many cells', () => {
    const lines = organisationsCsv([org, { ...org, id: 'org-2', name: 'Plain', signUpSource: null, progress: undefined }]).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0].startsWith('organisation,email,first_name,signed_up_at,last_active_at,source,utm_source,')).toBe(true);
    const cells = lines[0].split(',').length;
    // The first row has a quoted name with a comma in it
    expect(lines[1].startsWith('"Youth Bridge, Riga",anna@youthbridge.example,Anna,2026-12-12T09:30:00.000Z,2026-12-12T10:00:00.000Z,outreach,outreach,,ikab,')).toBe(true);
    expect(lines[1]).toContain(',SUBMISSION,3,1,12,8,2,1,95.00,2026-12-12T11:00:00.000Z,"Voices ""25""",Latvia,2027-01-03,2027-01-10,1,no,');
    expect(lines[2].split(',')).toHaveLength(cells);
    expect(lines[2].endsWith(',yes,no,org-2')).toBe(true);
  });

  it('keeps a spreadsheet from running a name as a formula', () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(csvCell('+31 6 1234')).toBe("'+31 6 1234");
    expect(csvCell('@home')).toBe("'@home");
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
  });
});
