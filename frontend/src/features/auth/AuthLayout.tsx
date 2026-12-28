import { type ReactNode, useEffect } from 'react';
import { hostKind } from '../../app/host';
import { Logo } from '../../shared/ui/brand';
import { Skeleton } from '../../shared/ui/states';
import { useTenantInfo } from '../tenant/useTenantInfo';

/** The sign-in screens are always light, whatever the theme preference: no dark form (Step 19). */
function useLightTheme(): void {
  useEffect(() => {
    const root = document.documentElement;
    const before = root.getAttribute('data-theme');
    root.setAttribute('data-theme', 'light');
    return () => {
      if (before === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', before);
    };
  }, []);
}

const WHO = [
  ['Learners', 'Study at your own pace and see exactly what is left.'],
  ['Trainers', 'Set exams, mark spoken and written work, track every batch.'],
  ['Administrators', 'Run programs, review reports, keep an audit trail.'],
] as const;

/** What the product is, on navy beside the form (below it on a phone). Words only. */
function Statement() {
  return (
    <aside className="auth-aside" aria-label="About JCS iLearn">
      <div className="auth-aside-main">
        <p className="caps text-on-navy-muted">Learning management for colleges</p>
        <p className="auth-statement font-display font-semibold">
          Every course, exam and grade of your college, in one record.
        </p>
        <span aria-hidden="true" className="my-5 block h-[3px] w-14 bg-accent" />
        <p className="max-w-md text-lg leading-relaxed text-on-navy-soft">
          Lectures are recorded. Exams are timed and logged. Certificates can be checked by anyone
          who holds the link.
        </p>
      </div>
      <dl className="grid gap-5 sm:grid-cols-3">
        {WHO.map(([who, line]) => (
          <div key={who} className="border-t border-navy-rule pt-3">
            <dt className="caps text-on-navy-muted">{who}</dt>
            <dd className="mt-1.5 text-sm text-white">{line}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}

/** Frame of the public screens: the logo and the form on white at the left, the statement on navy at the right. */
export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  useLightTheme();
  const info = useTenantInfo();
  const name = info.data?.displayName;
  return (
    <div className="auth-stage">
      <div className="auth-form-col">
        <header>
          <Logo className="h-[3.375rem]" />
        </header>
        <main className="auth-main">
          <div className="auth-form">
            {hostKind === 'admin' && <p className="caps">JCS iLearn platform</p>}
            {hostKind === 'tenant' &&
              (name ? <p className="caps truncate">{name}</p> : <Skeleton className="h-4 w-48" />)}
            <h1 className="mt-2 text-[2.75rem] leading-none text-navy">{title}</h1>
            <span aria-hidden="true" className="mb-6 mt-4 block h-[3px] w-12 bg-accent" />
            {subtitle && <p className="-mt-2 mb-5 text-sm text-muted-foreground">{subtitle}</p>}
            {children}
          </div>
        </main>
      </div>
      <Statement />
    </div>
  );
}
