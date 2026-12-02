// "Chrome on Windows" instead of the browser's whole identification string (which stays in the tooltip).

const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'Mac'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];

export function deviceName(userAgent: string | null | undefined): string {
  if (!userAgent) return 'Unknown device';
  // anything that is not a browser string is shown as it is
  if (!userAgent.startsWith('Mozilla/')) return userAgent;
  const browser = BROWSERS.find(([p]) => p.test(userAgent))?.[1] ?? 'A browser';
  const system = SYSTEMS.find(([p]) => p.test(userAgent))?.[1];
  return system ? `${browser} on ${system}` : browser;
}
