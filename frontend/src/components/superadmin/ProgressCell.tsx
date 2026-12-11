import { clsx } from 'clsx';
import { shortDay } from '../../utils/sinceWhen';

/** How far an organisation has come since signing up (from GET /super-admin/organisations) */
export interface OrganisationProgress {
  /** Steps of the practice guide done (0 to 5); null when there is no practice project */
  practiceSteps: number | null;
  projects: number;
  participants: number;
  invited: number;
  /** Participants who handed in */
  submitted: number;
  /** Completed purchases */
  purchases: number;
  /** What those purchases came to, in cents */
  paidCents?: number;
  lastPurchaseAt?: string | null;
  /** The own project made last */
  latestProject?: { name: string; country: string; startDate: string; endDate: string } | null;
  reminderSentAt: string | null;
  stage: 'SIGNED_UP' | 'PROJECT' | 'PARTICIPANTS' | 'INVITED' | 'SUBMISSION';
}

const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The same progress in plain sentences, so that it can also be read without the colours
 * (by a screen reader, or by an assistant that reads the page as text).
 */
export function progressInWords(progress: OrganisationProgress): string[] {
  const lines: string[] = [];
  const practice = progress.practiceSteps;
  lines.push(
    practice === null
      ? 'No practice project'
      : practice === 0
        ? 'Practice project: not started'
        : practice >= 5
          ? 'Practice project: finished'
          : `Practice project: ${practice} of 5 steps done`
  );

  if (progress.projects === 0) {
    lines.push('No project of its own yet');
  } else {
    const latest = progress.latestProject;
    const people =
      progress.participants === 0
        ? 'no participants yet'
        : `${some(progress.participants, 'participant')}, ${progress.invited} invited, ${progress.submitted} handed in`;
    lines.push(`${some(progress.projects, 'own project')}: ${people}`);
    if (latest) lines.push(`Latest project: ${latest.name} (${latest.country}, ${shortDay(latest.startDate)} to ${shortDay(latest.endDate)})`);
  }

  lines.push(
    progress.purchases === 0
      ? 'Nothing bought'
      : `Bought ${some(progress.purchases, 'time')}, €${((progress.paidCents ?? 0) / 100).toFixed(2)} in total${progress.lastPurchaseAt ? `, last on ${shortDay(progress.lastPurchaseAt)}` : ''}`
  );
  return lines;
}

/**
 * One organisation's way in, as five dots: tried the practice project, set up a project of
 * its own, invited participants, got a first hand-in, bought a credit. Hover a dot for the
 * number behind it.
 */
export function ProgressCell({ progress }: { progress?: OrganisationProgress }) {
  if (!progress) return <span className="text-gray-600">—</span>;
  const practice = progress.practiceSteps ?? 0;
  const marks = [
    {
      label: 'Practice',
      state: practice >= 5 ? 'done' : practice > 0 ? 'partly' : 'none',
      title: progress.practiceSteps === null ? 'No practice project' : `Practice project: ${practice} of 5 steps done`,
    },
    {
      label: 'Project',
      state: progress.participants > 0 ? 'done' : progress.projects > 0 ? 'partly' : 'none',
      title: `${progress.projects} own project${progress.projects === 1 ? '' : 's'}, ${progress.participants} participant${progress.participants === 1 ? '' : 's'}`,
    },
    { label: 'Invited', state: progress.invited > 0 ? 'done' : 'none', title: `${progress.invited} participant${progress.invited === 1 ? '' : 's'} invited` },
    { label: 'Hand-in', state: progress.submitted > 0 ? 'done' : 'none', title: `${progress.submitted} participant${progress.submitted === 1 ? '' : 's'} handed in` },
    { label: 'Bought', state: progress.purchases > 0 ? 'done' : 'none', title: `${progress.purchases} purchase${progress.purchases === 1 ? '' : 's'}` },
  ] as const;

  return (
    <div data-progress={progress.stage}>
      <div className="flex items-center gap-1.5">
        {marks.map((mark) => (
          <span
            key={mark.label}
            title={mark.title}
            aria-label={mark.title}
            className={clsx(
              'px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap',
              mark.state === 'done' ? 'bg-emerald-600/25 text-emerald-300' : mark.state === 'partly' ? 'bg-amber-500/20 text-amber-300' : 'bg-gray-700/60 text-gray-500'
            )}
          >
            {mark.label}
          </span>
        ))}
      </div>
      <ul className="mt-1.5 space-y-0.5 text-xs text-gray-400" data-progress-words>
        {progressInWords(progress).map((line) => (
          <li key={line}>{line}</li>
        ))}
        {progress.reminderSentAt && (
          <li title="The one reminder for an organisation that had not got going three days after signing up">
            Reminder email sent on {shortDay(progress.reminderSentAt)}
          </li>
        )}
      </ul>
    </div>
  );
}
