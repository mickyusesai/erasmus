import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Download, ExternalLink, FileSpreadsheet, FlaskConical, Plus, Search, X } from 'lucide-react';
import { ProgressCell, type OrganisationProgress } from './ProgressCell';
import { dayAndTime, daysSince, howLongAgo, shortDay } from '../../utils/sinceWhen';
import { sourceInWords, type SignUpSource } from '../../utils/signUpSource';
import { organisationsCsv } from '../../utils/organisationsCsv';

export interface Organisation {
  id: string;
  name: string;
  email: string;
  /** The first name of whoever signed up */
  contactFirstName?: string | null;
  projectCredits: number;
  hasAnnualLicense: boolean;
  annualLicenseExpiresAt?: string;
  foundingCreditClaimed: boolean;
  foundingCreditUsed: boolean;
  /** When the free first project was made, if it was */
  freeProjectUsedAt?: string | null;
  isActive: boolean;
  isTestAccount?: boolean;
  createdAt: string;
  /** When the organisation itself was last signed in and busy; empty when not since `lastSeenSince` */
  lastSeenAt?: string | null;
  _count: {
    projects: number;
  };
  /** How far the organisation has come since signing up */
  progress?: OrganisationProgress;
  /** Where it came from, as noted at sign-up; empty for sign-ups from before `signUpSourceSince` */
  signUpSource?: SignUpSource | null;
  /** The affiliate this organisation is a customer of */
  cameVia?: { affiliateName: string; affiliateCode: string | null; since: string; addedByHand: boolean } | null;
}

const SHOW = {
  all: 'All organisations',
  week: 'Signed up in the last 7 days',
  month: 'Signed up in the last 30 days',
  notStarted: 'Signed up, no project of their own yet',
  noPurchase: 'Have a project, bought nothing yet',
  bought: 'Bought something',
} as const;
type Show = keyof typeof SHOW;

function isShown(org: Organisation, show: Show): boolean {
  switch (show) {
    case 'week':
      return daysSince(org.createdAt) < 7;
    case 'month':
      return daysSince(org.createdAt) < 30;
    case 'notStarted':
      return (org.progress?.projects ?? org._count.projects) === 0;
    case 'noPurchase':
      return (org.progress?.projects ?? org._count.projects) > 0 && (org.progress?.purchases ?? 0) === 0;
    case 'bought':
      return (org.progress?.purchases ?? 0) > 0;
    default:
      return true;
  }
}

function matches(org: Organisation, words: string): boolean {
  if (!words) return true;
  const text = [
    org.name,
    org.email,
    org.contactFirstName,
    org.cameVia?.affiliateCode,
    org.cameVia?.affiliateName,
    org.progress?.latestProject?.name,
    sourceInWords(org.signUpSource),
    org.signUpSource?.referrer,
    org.signUpSource?.websiteReferrer,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return words.split(/\s+/).every((word) => text.includes(word));
}

/** "Last active", or since when the organisation has not been back */
function LastActive({ org, lastSeenSince }: { org: Organisation; lastSeenSince?: string }) {
  if (org.lastSeenAt) {
    return (
      <>
        <p className="text-gray-300">{howLongAgo(org.lastSeenAt)}</p>
        <p className="text-xs text-gray-500">{dayAndTime(org.lastSeenAt)}</p>
      </>
    );
  }
  // Kept since a certain day only: for an older organisation, "not since then" is all that is known
  const keptFrom = lastSeenSince ? new Date(`${lastSeenSince}T00:00:00Z`) : null;
  if (keptFrom && new Date(org.createdAt) < keptFrom) {
    return (
      <p className="text-gray-500" title="Last active is kept since this day. This organisation has not signed in since.">
        Not since {shortDay(keptFrom)}
      </p>
    );
  }
  return <p className="text-gray-500">Not since signing up</p>;
}

/** Where a sign-up came from, or that this was not kept yet when it signed up */
function Source({ org, since }: { org: Organisation; since?: string }) {
  if (org.isTestAccount) return null;
  const source = org.signUpSource;
  if (!source) {
    const keptFrom = since ? new Date(`${since}T00:00:00Z`) : null;
    const before = keptFrom && new Date(org.createdAt) < keptFrom;
    return (
      <p className="text-xs text-gray-500" title={before ? `Where a sign-up came from is kept since ${shortDay(keptFrom)}` : 'The browser kept no note of where this visitor came from'}>
        Source: {before ? 'not recorded' : 'not known'}
      </p>
    );
  }
  return (
    <p className="text-xs text-emerald-300/90" title={[source.websiteReferrer && `Came to the website from ${source.websiteReferrer}`, source.referrer && `Linked from ${source.referrer}`, source.landingPage && `First page here: ${source.landingPage}`, source.firstSeenAt && `First visit ${dayAndTime(source.firstSeenAt)}`].filter(Boolean).join('\n')}>
      Source: {sourceInWords(source)}
    </p>
  );
}

/** The rows as a CSV file: to read here, to copy or to download */
function CsvModal({ organisations, onClose }: { organisations: Organisation[]; onClose: () => void }) {
  const csv = useMemo(() => organisationsCsv(organisations), [organisations]);
  const [copied, setCopied] = useState(false);

  const download = () => {
    const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `easyreimburse-organisations-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(csv);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Organisations as CSV">
      <div className="bg-gray-800 border border-gray-700 rounded-xl w-full max-w-5xl max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-gray-700 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-white">Organisations as CSV</h3>
            <p className="text-sm text-gray-400">
              {organisations.length} {organisations.length === 1 ? 'row' : 'rows'}, the ones shown in the table. Moments are in UTC.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={copy} className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-200 border border-gray-600 rounded-lg hover:border-gray-400">
              <Copy className="w-4 h-4" />
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button onClick={download} className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700">
              <Download className="w-4 h-4" />
              Download
            </button>
            <button onClick={onClose} aria-label="Close" className="p-2 text-gray-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <pre data-organisations-csv className="m-0 p-4 overflow-auto text-xs leading-relaxed text-gray-300 select-all whitespace-pre">
          {csv}
        </pre>
      </div>
    </div>
  );
}

interface Props {
  organisations: Organisation[];
  /** The day from which "last active" is kept (YYYY-MM-DD) */
  lastSeenSince?: string;
  /** The day from which the source of a sign-up is kept (YYYY-MM-DD) */
  signUpSourceSince?: string;
  onGrant: (organisation: Organisation) => void;
}

/** Every organisation, newest first: who signed up when, how far they came, when they were last here */
export function OrganisationsPanel({ organisations, lastSeenSince, signUpSourceSince, onGrant }: Props) {
  const [showCsv, setShowCsv] = useState(false);
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<Show>('all');

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();
    return organisations.filter((org) => isShown(org, show) && matches(org, words));
  }, [organisations, search, show]);

  return (
    <div className="bg-gray-800 rounded-xl border border-gray-700 overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-700 flex flex-wrap items-center gap-3 justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Organisations</h2>
          <p className="text-sm text-gray-400" data-shown-count>
            {shown.length === organisations.length ? `${organisations.length} in total, newest first` : `Showing ${shown.length} of ${organisations.length}, newest first`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, email, project or source"
              aria-label="Search organisations"
              className="pl-9 pr-3 py-2 w-64 max-w-full bg-gray-900 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <select
            value={show}
            onChange={(e) => setShow(e.target.value as Show)}
            aria-label="Which organisations to show"
            className="px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
          >
            {(Object.keys(SHOW) as Show[]).map((key) => (
              <option key={key} value={key}>
                {SHOW[key]}
              </option>
            ))}
          </select>
          <button
            onClick={() => setShowCsv(true)}
            disabled={shown.length === 0}
            title="The rows shown, as a CSV file to read, copy or download"
            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-200 border border-gray-700 rounded-lg hover:border-gray-500 disabled:opacity-40"
          >
            <FileSpreadsheet className="w-4 h-4" />
            CSV
          </button>
        </div>
      </div>
      {showCsv && <CsvModal organisations={shown} onClose={() => setShowCsv(false)} />}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="bg-gray-750 border-b border-gray-700">
              <th className="px-4 first:pl-6 last:pr-6 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wider">Organisation</th>
              <th className="px-4 first:pl-6 last:pr-6 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wider">Contact</th>
              <th className="px-4 first:pl-6 last:pr-6 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wider">Last active</th>
              <th className="px-4 first:pl-6 last:pr-6 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wider">How far</th>
              <th className="px-4 first:pl-6 last:pr-6 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wider">Account</th>
              <th className="px-4 first:pl-6 last:pr-6 py-3 text-right text-xs font-medium text-gray-400 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-700">
            {shown.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-8 text-center text-gray-400">
                  {organisations.length === 0 ? (
                    'No organisations yet'
                  ) : (
                    <>
                      No organisation fits.{' '}
                      <button
                        onClick={() => {
                          setSearch('');
                          setShow('all');
                        }}
                        className="text-blue-400 hover:text-blue-300 underline"
                      >
                        Show all
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ) : (
              shown.map((org) => (
                <tr key={org.id} className="hover:bg-gray-750 align-top" data-organisation={org.id}>
                  <td className="px-4 first:pl-6 last:pr-6 py-4">
                    <p className="text-white font-medium flex items-center gap-2 flex-wrap">
                      {org.name}
                      {daysSince(org.createdAt) < 7 && !org.isTestAccount && (
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-blue-500/20 text-blue-300 whitespace-nowrap">New</span>
                      )}
                      {org.isTestAccount && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/20 text-amber-300 whitespace-nowrap">
                          <FlaskConical className="w-3 h-3" /> Onboarding test account
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-gray-400 whitespace-nowrap">Signed up {dayAndTime(org.createdAt)}</p>
                    <p className="text-xs text-gray-500">{howLongAgo(org.createdAt)}</p>
                    <Source org={org} since={signUpSourceSince} />
                  </td>
                  <td className="px-4 first:pl-6 last:pr-6 py-4">
                    {org.contactFirstName && <p className="text-gray-200">{org.contactFirstName}</p>}
                    <p className="text-gray-300">{org.email}</p>
                    {org.cameVia && (
                      <p className="text-xs text-purple-300 mt-1" title={org.cameVia.addedByHand ? 'Linked to this affiliate by hand' : "Used the affiliate's code at checkout"}>
                        Customer of affiliate {org.cameVia.affiliateName}
                        {org.cameVia.affiliateCode ? ` (${org.cameVia.affiliateCode})` : ''}
                      </p>
                    )}
                  </td>
                  <td className="px-4 first:pl-6 last:pr-6 py-4 text-sm whitespace-nowrap">
                    <LastActive org={org} lastSeenSince={lastSeenSince} />
                  </td>
                  <td className="px-4 first:pl-6 last:pr-6 py-4 min-w-[17rem]">
                    <ProgressCell progress={org.progress} />
                  </td>
                  <td className="px-4 first:pl-6 last:pr-6 py-4">
                    <div className="flex flex-col items-start gap-1.5 whitespace-nowrap">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-medium bg-yellow-600/20 text-yellow-400">
                        {org.projectCredits} {org.projectCredits === 1 ? 'credit' : 'credits'}
                      </span>
                      {org.hasAnnualLicense ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-medium bg-purple-600/20 text-purple-400">Annual license</span>
                      ) : org.foundingCreditClaimed && !org.foundingCreditUsed ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-medium bg-green-600/20 text-green-400">Founding</span>
                      ) : null}
                      {org.freeProjectUsedAt && (
                        <span className="text-xs text-gray-500" title={`The free first project was made on ${shortDay(org.freeProjectUsedAt)}`}>
                          Free project used
                        </span>
                      )}
                      {org.isActive ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-medium bg-green-600/20 text-green-400">Active</span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-medium bg-red-600/20 text-red-400">Inactive</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 first:pl-6 last:pr-6 py-4 text-right">
                    <div className="inline-flex flex-col items-stretch gap-2">
                      <button
                        onClick={() => onGrant(org)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-yellow-600 hover:bg-yellow-700 text-white text-sm font-medium rounded-lg transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        Grant
                      </button>
                      <Link
                        to={`/super-admin/org/${org.id}`}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                        Manage
                      </Link>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
