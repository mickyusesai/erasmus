import { useState } from 'react';
import clsx from 'clsx';
import {
  ArrowRight,
  Banknote,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Euro,
  FileMinus,
  FilePlus,
  FileText,
  History,
  Mail,
  MessageSquare,
  Minus,
  Plus,
  RotateCcw,
  Send,
  Pencil,
} from 'lucide-react';
import { Card, CardContent } from '../ui/Card';
import type { FileChange, HistoryEntry, ReopenedView } from '../../services/api';
import { dayAndTime, shortDay } from '../../utils/sinceWhen';

const CHANGE_LOOK: Record<FileChange['kind'], { icon: typeof Plus; tone: string }> = {
  AMOUNT_CHANGED: { icon: Euro, tone: 'bg-indigo-50 text-indigo-600' },
  BANK_CHANGED: { icon: Banknote, tone: 'bg-red-50 text-red-600' },
  TRIP_ADDED: { icon: Plus, tone: 'bg-emerald-50 text-emerald-600' },
  TRIP_REMOVED: { icon: Minus, tone: 'bg-gray-100 text-gray-600' },
  TRIP_CHANGED: { icon: Pencil, tone: 'bg-amber-50 text-amber-600' },
  FILE_ADDED: { icon: FilePlus, tone: 'bg-emerald-50 text-emerald-600' },
  FILE_REMOVED: { icon: FileMinus, tone: 'bg-gray-100 text-gray-600' },
  FILE_CHANGED: { icon: FileText, tone: 'bg-amber-50 text-amber-600' },
  OTHER: { icon: Pencil, tone: 'bg-gray-100 text-gray-600' },
};

/**
 * What the participant changed after the organiser gave the file back. Open while there is
 * something to decide (the file is with the participant or waiting for approval); folded away
 * once it is approved or paid.
 */
export function ChangedSinceReopenCard({
  reopened,
  firstName,
  status,
  onGoToTrip,
}: {
  reopened: ReopenedView;
  firstName: string;
  status: string;
  onGoToTrip: (travelItemId: string) => void;
}) {
  const decided = status === 'ADMIN_APPROVED' || status === 'PAID';
  const [open, setOpen] = useState(!decided);
  const waiting = status === 'DRAFT';
  const count = reopened.changes.length;

  const heading = waiting
    ? `You gave this back on ${shortDay(reopened.reopenedAt)}. ${firstName} has not submitted it again yet`
    : `What ${firstName} changed after you gave it back on ${shortDay(reopened.reopenedAt)}`;

  return (
    <Card>
      <CardContent className="p-4" data-changed-since-reopen>
        <button type="button" className="w-full flex items-start justify-between gap-3 text-left" onClick={() => setOpen(!open)}>
          <div className="flex items-start gap-2 min-w-0">
            <RotateCcw className="w-4 h-4 text-primary-500 flex-shrink-0 mt-1" />
            <div className="min-w-0">
              <p className="font-semibold text-gray-900">{heading}</p>
              <p className="text-sm text-gray-500 mt-0.5">
                {count === 0
                  ? waiting
                    ? 'Nothing has changed so far.'
                    : 'Nothing was changed: it came back exactly as it was.'
                  : `${count} change${count === 1 ? '' : 's'}${waiting ? ' so far' : ''}${reopened.resubmittedAt ? `, submitted again on ${dayAndTime(reopened.resubmittedAt)}` : ''}`}
              </p>
            </div>
          </div>
          {open ? <ChevronUp className="w-4 h-4 text-gray-400 flex-shrink-0 mt-1" /> : <ChevronDown className="w-4 h-4 text-gray-400 flex-shrink-0 mt-1" />}
        </button>

        {open && (
          <div className="mt-3 space-y-3">
            {reopened.message && (
              <div className="rounded-xl bg-gray-50 p-3">
                <p className="text-xs font-semibold text-gray-500">What you asked</p>
                <p className="text-sm text-gray-800 whitespace-pre-wrap mt-1">{reopened.message}</p>
              </div>
            )}

            {count > 0 && (
              <ul className="space-y-2">
                {reopened.changes.map((change, i) => {
                  const look = CHANGE_LOOK[change.kind] ?? CHANGE_LOOK.OTHER;
                  const Icon = look.icon;
                  return (
                    <li key={i} className="flex items-start gap-3 rounded-xl border border-gray-200 p-3" data-change={change.kind}>
                      <span className={clsx('w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0', look.tone)}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-gray-900">
                          {change.title}
                          {change.tripId && (
                            <button onClick={() => onGoToTrip(change.tripId!)} className="ml-2 text-xs font-medium text-primary-600 hover:underline inline-flex items-center gap-0.5">
                              Go to trip <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </p>
                        <ul className="mt-0.5 space-y-0.5">
                          {change.details.map((detail, j) => (
                            <li key={j} className="text-sm text-gray-600 break-words">
                              {detail}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="text-xs text-gray-500">
              {reopened.exact
                ? 'Compared with the file exactly as it was when you gave it back: trips, prices, files, bank details. Anything not listed here is unchanged.'
                : 'You gave this back before EasyReimburse kept the file as it was at that moment, so this lists what was recorded since: new trips, new files and edits. It may not be complete. From now on every change is listed.'}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const STEP_ICON: Record<string, typeof Mail> = { SUBMITTED: Send, REOPENED: RotateCcw, APPROVED: CheckCircle, PAID: Euro };

const WHO_TONE: Record<HistoryEntry['who'], string> = {
  YOU: 'bg-primary-50 text-primary-600',
  PARTICIPANT: 'bg-emerald-50 text-emerald-600',
  EASYREIMBURSE: 'bg-gray-100 text-gray-500',
};

const EMAIL_STATUS: Record<string, { text: string; tone: string }> = {
  FAILED: { text: 'Could not be sent', tone: 'text-red-600' },
  SHOWN: { text: 'Shown to you, not sent (example project)', tone: 'text-gray-500' },
  NOT_SENT: { text: 'Not sent: an example address', tone: 'text-gray-500' },
};

/**
 * Everything between the organiser and this participant, newest first: what was written, what
 * was answered, and when the file was submitted, given back, approved and paid.
 */
export function HistoryCard({ history, firstName }: { history: HistoryEntry[]; firstName: string }) {
  const [showAll, setShowAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const SHORT = 5;
  const shown = showAll ? history : history.slice(0, SHORT);

  return (
    <Card>
      <CardContent className="p-4" data-history>
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-primary-500" />
          <h3 className="font-semibold text-gray-900">History with {firstName}</h3>
          {history.length > 0 && <span className="text-xs text-gray-400">{history.length}</span>}
        </div>
        <p className="text-xs text-gray-500 mt-0.5">What you wrote, what {firstName} answered, and what happened when. Newest first.</p>

        {history.length === 0 ? (
          <p className="text-sm text-gray-500 mt-3">Nothing yet. Emails you send from here, replies and decisions will show up in this list.</p>
        ) : (
          <ol className="mt-3 space-y-3">
            {shown.map((entry) => {
              const Icon = entry.type === 'REPLY' ? MessageSquare : entry.type === 'STEP' ? STEP_ICON[entry.kind] ?? CheckCircle : Mail;
              const status = entry.email ? EMAIL_STATUS[entry.email.status] : undefined;
              const open = openId === entry.id;
              return (
                <li key={entry.id} className="flex items-start gap-2.5" data-history-entry={entry.kind}>
                  <span className={clsx('w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0', WHO_TONE[entry.who])}>
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-gray-900">{entry.title}</p>
                    <p className="text-xs text-gray-400">{dayAndTime(entry.at)}</p>
                    {entry.message && (
                      <p className={clsx('mt-1 text-sm text-gray-700 whitespace-pre-wrap break-words rounded-lg px-2.5 py-1.5', entry.who === 'PARTICIPANT' ? 'bg-emerald-50' : 'bg-gray-50')}>
                        {entry.message}
                      </p>
                    )}
                    {status && <p className={clsx('text-xs mt-1', status.tone)}>{status.text}</p>}
                    {entry.email && entry.email.text && (
                      <>
                        <button onClick={() => setOpenId(open ? null : entry.id)} className="mt-1 text-xs text-gray-500 hover:text-gray-700 underline">
                          {open ? 'Hide the email' : 'Read the email'}
                        </button>
                        {open && (
                          <div className="mt-1.5 rounded-lg bg-gray-50 p-2.5">
                            <p className="text-xs font-semibold text-gray-600 break-words">{entry.email.subject}</p>
                            {entry.email.to && <p className="text-xs text-gray-400">To {entry.email.to}</p>}
                            <pre className="mt-1.5 whitespace-pre-wrap break-words text-xs text-gray-700 font-sans">{entry.email.text}</pre>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {history.length > SHORT && (
          <button onClick={() => setShowAll(!showAll)} className="mt-3 text-sm font-medium text-primary-600 hover:text-primary-700">
            {showAll ? 'Show less' : `Show all ${history.length}`}
          </button>
        )}
      </CardContent>
    </Card>
  );
}
