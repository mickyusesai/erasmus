import type { Organisation } from '../components/superadmin/OrganisationsPanel';
import { sourceChannel } from './signUpSource';

type Cell = string | number | boolean | null | undefined;

/**
 * One cell of a CSV file. Names and sources are typed in by whoever signs up, so a cell
 * that a spreadsheet would run as a formula (starting with = + - @) gets a quote in front.
 */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  let cell = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`;
  return /[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

const day = (value?: string | null) => (value ? value.slice(0, 10) : '');

/** The columns of the export: a heading and where its value comes from */
const COLUMNS: [string, (org: Organisation) => Cell][] = [
  ['organisation', (o) => o.name],
  ['email', (o) => o.email],
  ['first_name', (o) => o.contactFirstName],
  ['signed_up_at', (o) => o.createdAt],
  ['last_active_at', (o) => o.lastSeenAt],
  ['source', (o) => sourceChannel(o.signUpSource)],
  ['utm_source', (o) => o.signUpSource?.utmSource],
  ['utm_medium', (o) => o.signUpSource?.utmMedium],
  ['utm_campaign', (o) => o.signUpSource?.utmCampaign],
  ['utm_content', (o) => o.signUpSource?.utmContent],
  ['utm_term', (o) => o.signUpSource?.utmTerm],
  ['referrer', (o) => o.signUpSource?.referrer],
  ['website_referrer', (o) => o.signUpSource?.websiteReferrer],
  ['landing_page', (o) => o.signUpSource?.landingPage],
  ['first_visit_at', (o) => o.signUpSource?.firstSeenAt],
  ['affiliate', (o) => o.cameVia?.affiliateName],
  ['affiliate_code', (o) => o.cameVia?.affiliateCode],
  ['stage', (o) => o.progress?.stage],
  ['practice_steps_done', (o) => o.progress?.practiceSteps],
  ['own_projects', (o) => o.progress?.projects ?? o._count.projects],
  ['participants', (o) => o.progress?.participants],
  ['invited', (o) => o.progress?.invited],
  ['handed_in', (o) => o.progress?.submitted],
  ['purchases', (o) => o.progress?.purchases],
  ['paid_eur', (o) => (o.progress ? ((o.progress.paidCents ?? 0) / 100).toFixed(2) : '')],
  ['last_purchase_at', (o) => o.progress?.lastPurchaseAt],
  ['latest_project', (o) => o.progress?.latestProject?.name],
  ['latest_project_country', (o) => o.progress?.latestProject?.country],
  ['latest_project_start', (o) => day(o.progress?.latestProject?.startDate)],
  ['latest_project_end', (o) => day(o.progress?.latestProject?.endDate)],
  ['credits', (o) => o.projectCredits],
  ['annual_license', (o) => o.hasAnnualLicense],
  ['free_project_used_at', (o) => o.freeProjectUsedAt],
  ['reminder_sent_at', (o) => o.progress?.reminderSentAt],
  ['active', (o) => o.isActive],
  ['test_account', (o) => !!o.isTestAccount],
  ['id', (o) => o.id],
];

/** The organisations as a CSV file: one heading row, one row each. Moments are in UTC */
export function organisationsCsv(organisations: Organisation[]): string {
  const rows = [COLUMNS.map(([heading]) => heading), ...organisations.map((org) => COLUMNS.map(([, value]) => csvCell(value(org))))];
  return rows.map((row) => row.join(',')).join('\n');
}
