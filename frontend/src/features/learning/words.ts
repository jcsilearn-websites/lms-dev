import type { ItemLock } from '@lms/backend/contracts';

// Plain words for what the API says in codes, and the two sums the screens make.

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** A calendar day the API sent as YYYY-MM-DD: it is already the college's day, so no time zone may move it. */
export const day = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

/** What holds a closed item closed. */
export function lockWords(lock: ItemLock): string {
  if (lock.kind === 'after_complete')
    return lock.refTitle ? `Finish "${lock.refTitle}" first` : 'Finish the step before it first';
  if (lock.kind === 'min_score')
    return `Score ${lock.minPercent}% in "${lock.refTitle ?? 'the required quiz'}" first`;
  return lock.at ? `Opens ${when(lock.at)}` : 'Not open yet';
}

/** The whole-number percentage of an exact score num / den; null while there is no evidence. */
export function exactPercent(num: string, den: string): number | null {
  const d = Number(den);
  if (!(d > 0)) return null;
  // the small term puts 12.4999999999 (a binary shadow of 12.5) back on the half it came from
  return Math.round((Number(num) * 100) / d + 1e-9);
}

/** Done of total as a whole percentage; null when there is nothing to do yet. */
export const share = (done: number, total: number): number | null =>
  total > 0 ? Math.floor((done * 100) / total) : null;
