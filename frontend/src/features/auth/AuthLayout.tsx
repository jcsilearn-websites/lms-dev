import type { ReactNode } from 'react';
import { hostKind } from '../../app/host';
import { CollegeMark, PoweredBy, ProductLogo } from '../../shared/ui/brand';
import { Skeleton } from '../../shared/ui/states';
import { useTenantInfo } from '../tenant/useTenantInfo';

/** Frame of the public screens: who this is (the college, or the product on the platform host) above a card. */
export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const info = useTenantInfo();
  const admin = hostKind === 'admin';
  const name = info.data?.displayName;
  return (
    <div className="auth-backdrop flex min-h-screen flex-col">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-10">
        <div className="card rise-in rounded-xl px-5 py-7 sm:px-8 sm:py-9">
          <header className="mb-6 text-center">
            {admin ? (
              <>
                <ProductLogo className="h-10" />
                <p className="mt-2 text-sm font-semibold text-muted-foreground">
                  JCS iLearn platform
                </p>
              </>
            ) : (
              // fixed height: no layout shift when the college name arrives
              <div className="flex min-h-[5.5rem] flex-col items-center gap-2.5">
                {name ? (
                  <>
                    <CollegeMark name={name} className="h-12 w-12 text-base" />
                    <p className="text-balance font-display font-semibold">{name}</p>
                  </>
                ) : (
                  <>
                    <Skeleton className="h-12 w-12" />
                    <Skeleton className="h-5 w-48" />
                  </>
                )}
              </div>
            )}
            <h1 className="mt-4 text-2xl font-bold">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
          </header>
          {children}
        </div>
        {!admin && <PoweredBy />}
      </main>
    </div>
  );
}
