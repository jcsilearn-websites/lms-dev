/**
 * One documented rule for the status of a department: its average completion of required items.
 * At or above NOMINAL_FROM is healthy (green), below AT_RISK_BELOW is at risk (red), between is on watch (amber).
 */
export const NOMINAL_FROM = 60;
export const AT_RISK_BELOW = 40;

export function departmentStatus(completion: number | null): {
  word: string;
  meaning: 'positive' | 'pending' | 'negative' | 'neutral';
} {
  if (completion === null) return { word: 'No data', meaning: 'neutral' };
  if (completion >= NOMINAL_FROM) return { word: 'Nominal', meaning: 'positive' };
  if (completion < AT_RISK_BELOW) return { word: 'At risk', meaning: 'negative' };
  return { word: 'Watch', meaning: 'pending' };
}
