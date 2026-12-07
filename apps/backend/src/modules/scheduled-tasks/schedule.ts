import { DateRangeUtil } from '../../common/utils/date-range.util';

// App configuration sets the local timezone for both the scheduler and record queries.
export const localDay = (date: Date) => DateRangeUtil.toDateString(date);

function occurrence(time: string, day: Date, daysAhead: number): Date {
  const [hour, minute] = time.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + daysAhead, hour, minute);
}

export function nextOccurrence(time: string, now: Date): Date {
  const today = occurrence(time, now, 0);
  return today > now ? today : subsequentOccurrence(time, now);
}

export function subsequentOccurrence(time: string, previous: Date): Date {
  return occurrence(time, previous, 1);
}
