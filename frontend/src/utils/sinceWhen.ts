const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const two = (n: number) => String(n).padStart(2, '0');

function asDate(value: string | Date): Date | null {
  const date = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A day, the same in every browser: "9 Dec 2026" (the day it is where the reader is) */
export function shortDay(value: string | Date): string {
  const date = asDate(value);
  return date ? `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}` : '';
}

/** A moment: "9 Dec 2026, 14:32" (the reader's own clock) */
export function dayAndTime(value: string | Date): string {
  const date = asDate(value);
  return date ? `${shortDay(date)}, ${two(date.getHours())}:${two(date.getMinutes())}` : '';
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** How long ago a moment was, in the one unit that says enough: "3 hours ago", "2 weeks ago" */
export function howLongAgo(value: string | Date, now: Date = new Date()): string {
  const date = asDate(value);
  if (!date) return '';
  const passed = now.getTime() - date.getTime();
  const some = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (passed < HOUR) return 'less than an hour ago';
  if (passed < DAY) return some(Math.floor(passed / HOUR), 'hour');
  if (passed < 14 * DAY) return some(Math.floor(passed / DAY), 'day');
  if (passed < 60 * DAY) return some(Math.floor(passed / (7 * DAY)), 'week');
  if (passed < 365 * DAY) return some(Math.floor(passed / (30 * DAY)), 'month');
  return some(Math.floor(passed / (365 * DAY)), 'year');
}

/** Days passed since a moment (whole days, 0 within the first day) */
export function daysSince(value: string | Date, now: Date = new Date()): number {
  const date = asDate(value);
  return date ? Math.floor((now.getTime() - date.getTime()) / DAY) : Number.POSITIVE_INFINITY;
}
