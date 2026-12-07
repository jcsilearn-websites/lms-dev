import { Outlet } from '@tanstack/react-router';
import { lazy, Suspense, useEffect } from 'react';
import { useTenantInfo } from '../features/tenant/useTenantInfo';
import { ApiError } from '../shared/api/client';
import { Toaster } from '../shared/ui/toast';
import { hostKind } from './host';
import { applyBrandColor } from './theme';

// a college that does not exist is the rare case: its screen is a chunk of its own, off the sign-in page's budget
const TenantNotFound = lazy(() =>
  import('../features/tenant/TenantNotFound').then((m) => ({ default: m.TenantNotFound })),
);

/**
 * Wraps every route: applies the college branding (colour + page title), shows the friendly 404 for a
 * college that does not exist or is suspended, and hosts the toast container.
 */
export function RootLayout() {
  const info = useTenantInfo();
  const color = info.data?.primaryColor;
  const name = info.data?.displayName;

  useEffect(() => {
    applyBrandColor(color);
  }, [color]);
  useEffect(() => {
    document.title = hostKind === 'admin' ? 'JCS iLearn platform' : (name ?? 'JCS iLearn');
  }, [name]);

  // the certificate check works on any address, also one that is no college (the main domain)
  const missing =
    hostKind === 'tenant' &&
    info.error instanceof ApiError &&
    info.error.status === 404 &&
    !window.location.pathname.startsWith('/verify/');
  return (
    <>
      {missing ? (
        <Suspense fallback={null}>
          <TenantNotFound />
        </Suspense>
      ) : (
        <Outlet />
      )}
      <Toaster />
    </>
  );
}
