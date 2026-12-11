import { describe, expect, it } from 'vitest';
import { progressInWords, type OrganisationProgress } from './ProgressCell';

const nothing: OrganisationProgress = {
  practiceSteps: null,
  projects: 0,
  participants: 0,
  invited: 0,
  submitted: 0,
  purchases: 0,
  reminderSentAt: null,
  stage: 'SIGNED_UP',
};

describe('how far an organisation has come, in words', () => {
  it('says so when nothing has happened since signing up', () => {
    expect(progressInWords(nothing)).toEqual(['No practice project', 'No project of its own yet', 'Nothing bought']);
    expect(progressInWords({ ...nothing, practiceSteps: 0 })[0]).toBe('Practice project: not started');
  });

  it('names the practice steps, the latest project, the participants and what was bought', () => {
    const lines = progressInWords({
      ...nothing,
      practiceSteps: 3,
      projects: 2,
      participants: 12,
      invited: 8,
      submitted: 1,
      purchases: 1,
      paidCents: 9500,
      lastPurchaseAt: new Date(2026, 11, 2, 10).toISOString(),
      latestProject: { name: 'Youth Voices', country: 'Portugal', startDate: new Date(2027, 0, 3, 12).toISOString(), endDate: new Date(2027, 0, 10, 12).toISOString() },
      stage: 'SUBMISSION',
    });
    expect(lines).toEqual([
      'Practice project: 3 of 5 steps done',
      '2 own projects: 12 participants, 8 invited, 1 handed in',
      'Latest project: Youth Voices (Portugal, 3 Jan 2027 to 10 Jan 2027)',
      'Bought 1 time, €95.00 in total, last on 2 Dec 2026',
    ]);
  });

  it('tells a finished practice project and a project without participants', () => {
    const lines = progressInWords({ ...nothing, practiceSteps: 5, projects: 1, stage: 'PROJECT' });
    expect(lines).toEqual(['Practice project: finished', '1 own project: no participants yet', 'Nothing bought']);
  });
});
