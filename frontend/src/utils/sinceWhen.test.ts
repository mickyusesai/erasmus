import { describe, expect, it } from 'vitest';
import { dayAndTime, daysSince, howLongAgo, shortDay } from './sinceWhen';
import { sessionEnds } from './superAdminSession';

describe('a moment written out', () => {
  it('is the day and the time on the reader\'s clock', () => {
    const moment = new Date(2026, 11, 9, 14, 5);
    expect(shortDay(moment)).toBe('9 Dec 2026');
    expect(dayAndTime(moment)).toBe('9 Dec 2026, 14:05');
    expect(dayAndTime('soon')).toBe('');
  });

  it('says how long ago in one unit', () => {
    const now = new Date('2026-12-11T12:00:00Z');
    const before = (ms: number) => new Date(now.getTime() - ms);
    const hour = 60 * 60 * 1000;
    expect(howLongAgo(before(10 * 60 * 1000), now)).toBe('less than an hour ago');
    expect(howLongAgo(before(hour), now)).toBe('1 hour ago');
    expect(howLongAgo(before(5 * hour), now)).toBe('5 hours ago');
    expect(howLongAgo(before(30 * hour), now)).toBe('1 day ago');
    expect(howLongAgo(before(13 * 24 * hour), now)).toBe('13 days ago');
    expect(howLongAgo(before(15 * 24 * hour), now)).toBe('2 weeks ago');
    expect(howLongAgo(before(100 * 24 * hour), now)).toBe('3 months ago');
    expect(howLongAgo(before(800 * 24 * hour), now)).toBe('2 years ago');
    expect(daysSince(before(30 * hour), now)).toBe(1);
  });
});

describe('the super-admin login in the browser', () => {
  const tokenEnding = (exp: unknown) => `x.${btoa(JSON.stringify({ type: 'superadmin', exp })).replace(/=+$/, '')}.y`;

  it('knows when it ends from the token itself', () => {
    expect(sessionEnds(tokenEnding(1799712000))?.toISOString()).toBe('2027-01-12T00:00:00.000Z');
  });

  it('does not know for something that is no token', () => {
    expect(sessionEnds(null)).toBeNull();
    expect(sessionEnds('not-a-token')).toBeNull();
    expect(sessionEnds('x.%%%.y')).toBeNull();
    expect(sessionEnds(tokenEnding('later'))).toBeNull();
  });
});
