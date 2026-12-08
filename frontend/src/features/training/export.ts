import type { CohortAnalytics } from '@lms/backend/contracts';

// The college-wide numbers as a CSV the browser makes from what it already shows. The same rule as every CSV the server writes:
// a cell that a spreadsheet could read as a formula gets an apostrophe in front.

export function csvCell(value: string | number | null): string {
  const text = value === null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function analyticsCsv(program: string, data: CohortAnalytics): string {
  const rows: (string | number | null)[][] = [
    ['Program', program],
    ['As of', data.asOf],
    ['Learners', data.learners],
  ];
  const s = data.summary;
  if (s)
    rows.push(
      ['Completed', s.completed],
      ['Completion rate (%)', s.completionRate],
      ['Average days to complete', s.averageDaysToComplete],
      ['Certificates', s.certificates],
      ['Active this week', s.activeThisWeek],
      [],
      ['Step', 'Finished', 'Share (%)'],
      ...data.items.map((i) => [i.title, i.completed, i.completionRate]),
      [],
      ['Skill', 'Average (%)', 'Below target', 'Learners with evidence'],
      ...data.skills.map((k) => [k.name, k.percent, k.belowTarget, k.learnersWithEvidence]),
    );
  return rows.map((r) => `${r.map(csvCell).join(',')}\r\n`).join('');
}
