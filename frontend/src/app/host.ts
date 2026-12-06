/**
 * 'admin' on admin.<domain> (platform area), 'common' on the main address (the one sign-in page, docs/adr/0027-common-login.md),
 * 'tenant' on <slug>.<domain>. Decided once from the hostname. The common host must also be listed in the API's COMMON_LOGIN_HOSTS:
 * `localhost` and `127.0.0.1` are always common (they cannot be a college host); a production address is added at BUILD time with
 * VITE_COMMON_LOGIN_HOSTS (comma-separated hostnames).
 */
export type HostKind = 'admin' | 'tenant' | 'common';

const COMMON_HOSTS = [
  'localhost',
  '127.0.0.1',
  ...(import.meta.env.VITE_COMMON_LOGIN_HOSTS ?? '').split(','),
]
  .map((h: string) => h.trim().toLowerCase())
  .filter(Boolean);

export function hostKindOf(hostname: string): HostKind {
  const host = hostname.toLowerCase();
  if (COMMON_HOSTS.includes(host)) return 'common';
  return host.split('.')[0] === 'admin' ? 'admin' : 'tenant';
}

export const hostKind: HostKind = hostKindOf(window.location.hostname);

/**
 * Where a person signs in when they do not know their college's address: the origin of the common host, or null when there is none
 * (a deployment without one, or a college host that is not under a known domain).
 */
export function commonLoginOrigin(
  loc: Pick<Location, 'protocol' | 'hostname' | 'port'> = window.location,
): string | null {
  const port = loc.port ? `:${loc.port}` : '';
  const custom = (import.meta.env.VITE_COMMON_LOGIN_HOSTS ?? '').split(',')[0]?.trim();
  if (custom) return `${loc.protocol}//${custom}${port}`;
  return loc.hostname.endsWith('.localhost') ? `${loc.protocol}//localhost${port}` : null;
}
