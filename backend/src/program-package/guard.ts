// Where `pnpm program:install` may write. It uses the OWNER connection (row-level security does not stop it), so the same rules as the demo and load-test
// commands (src/demo/guard.ts) apply:
//   - never with NODE_ENV=production or on Cloud Run;
//   - only against a database host on the allowlist: this machine, plus PROGRAM_INSTALL_ALLOWED_HOSTS (exact names or "*.suffix");
// ... UNLESS the command is given --allow-production AND --confirm-production <the college's slug, typed out>. Both are needed; the second
// cannot be a default or a flag without a value. The confirmation names the COLLEGE, so an install meant for one college cannot be pointed at another
// by editing one word of a command line that was copied from a runbook.

export const DEFAULT_ALLOWED = ['localhost', '127.0.0.1', '::1', '*.localhost'];

export class InstallGuardError extends Error {}

function allowlist(env: Record<string, string | undefined>): string[] {
  const extra = (env.PROGRAM_INSTALL_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  for (const h of extra) {
    if (!/^(\*\.)?[a-z0-9.-]+$/.test(h) || h === '*.')
      throw new InstallGuardError(
        `PROGRAM_INSTALL_ALLOWED_HOSTS: "${h}" is not a host name or a *.suffix`,
      );
  }
  return [...DEFAULT_ALLOWED, ...extra];
}

const allowed = (host: string, list: string[]) =>
  list.some((entry) =>
    entry.startsWith('*.')
      ? host.endsWith(entry.slice(1)) && host.length > entry.length - 1
      : host === entry,
  );

export interface InstallTarget {
  slug: string;
  databaseUrls: (string | undefined)[];
  allowProduction?: boolean | undefined;
  confirmProduction?: string | undefined;
}

/** Throws unless the target is allowed: a local or allowlisted database, or an explicit, confirmed production install. */
export function assertInstallTarget(
  t: InstallTarget,
  env: Record<string, string | undefined> = process.env,
): { production: boolean } {
  if (!/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(t.slug))
    throw new InstallGuardError('refusing: the college slug is not a slug');
  const list = allowlist(env);
  let hostsOk = true;
  let hostProblem = '';
  for (const url of t.databaseUrls) {
    if (!url)
      throw new InstallGuardError('refusing: DATABASE_URL (the owner connection) must be set');
    let host: string;
    try {
      host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
    } catch {
      throw new InstallGuardError('refusing: a database URL is not a URL');
    }
    if (!allowed(host, list)) {
      hostsOk = false;
      hostProblem = `the database host "${host}" is not on the allowlist (${list.join(', ')})`;
    }
  }
  const productionEnv = env.NODE_ENV === 'production' || Boolean(env.K_SERVICE);
  if (!productionEnv && hostsOk) return { production: false };
  const why = productionEnv ? 'NODE_ENV is production or this runs on Cloud Run' : hostProblem;
  if (!t.allowProduction)
    throw new InstallGuardError(
      `refusing: ${why}. A production install needs --allow-production and --confirm-production ${t.slug}`,
    );
  if (t.confirmProduction !== t.slug)
    throw new InstallGuardError(
      `refusing: --confirm-production must be the college's slug, typed out (${t.slug})`,
    );
  return { production: true };
}
