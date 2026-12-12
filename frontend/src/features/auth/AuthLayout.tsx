import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react';
import { hostKind } from '../../app/host';
import { Logo } from '../../shared/ui/brand';
import { Icon } from '../../shared/ui/icon';
import { BuildingIcon } from '../../shared/ui/icons';
import { Skeleton } from '../../shared/ui/states';
import { useTenantInfo } from '../tenant/useTenantInfo';

// the picture panel is a chunk of its own, loaded on wide screens only
const Aside = lazy(() => import('./AuthAside').then((m) => ({ default: m.AuthAside })));

const WIDE = '(min-width: 900px)';

function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia?.(WIDE).matches ?? false);
  useEffect(() => {
    const q = window.matchMedia?.(WIDE);
    if (!q) return;
    const on = () => setWide(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return wide;
}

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

/**
 * Frame of the public screens (Step 20): one white container on a light stage. Wide screens: a rounded photo slideshow on the left (the
 * same for everybody, no branding on it) and the form on the right, both exactly as tall as the container. The logo is at the top of the
 * form. Phones: the same form, no picture.
 */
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
  const wide = useWide();
  const plain = hostKind !== 'tenant'; // the platform and the common sign-in page belong to no college
  const platform = hostKind === 'admin';
  const name = info.data?.displayName;
  return (
    <div className="auth-stage">
      <div className="auth-shell">
        {wide && (
          <Suspense fallback={<div className="auth-aside" aria-hidden="true" />}>
            <Aside />
          </Suspense>
        )}
        <main className="auth-form-col">
          <div className="auth-form">
            <div className="mb-6">
              <Logo className="h-10" />
            </div>
            <div className="mb-5">
              {plain ? (
                <p className="text-sm font-semibold text-muted-foreground">
                  {platform ? 'JCS iLearn platform' : 'JCS iLearn'}
                </p>
              ) : name ? (
                <p className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
                  <Icon icon={BuildingIcon} size="sm" />
                  <span className="truncate">{name}</span>
                </p>
              ) : (
                <Skeleton className="h-5 w-48" />
              )}
              <h1 className="mt-2 text-2xl font-bold">{title}</h1>
              {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
            </div>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
