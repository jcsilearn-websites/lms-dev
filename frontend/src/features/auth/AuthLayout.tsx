import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react';
import { hostKind } from '../../app/host';
import { CollegeMark, Logo, PoweredBy } from '../../shared/ui/brand';
import { Skeleton } from '../../shared/ui/states';
import { useTenantInfo } from '../tenant/useTenantInfo';

// the moving picture is never worth an error screen: if its chunk cannot be fetched, the still picture (the poster) stays
const Scenery = lazy(() => import('./scenery/AuthScenery').catch(() => ({ default: () => null })));

/** True once the browser has had a chance to paint the form. */
function usePainted(): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setPainted(true));
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);
  return painted;
}

/**
 * Frame of the public screens, on a light stage (a blue-and-white gradient with the picture of an open book): the original logo and the tagline in dark navy, and beside them (below them on a
 * phone) a solid panel saying who this is (the college, or the platform) above the form.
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
  const info = useTenantInfo();
  const painted = usePainted();
  const plain = hostKind !== 'tenant'; // the platform and the common sign-in page belong to no college
  const name = info.data?.displayName;
  return (
    <div className="auth-stage">
      <div className="mx-auto grid min-h-screen w-full max-w-6xl content-center items-center gap-4 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-14 lg:px-8">
        <header className="auth-copy flex min-w-0 flex-col items-center gap-3 lg:items-start lg:self-start lg:pt-6">
          <Logo className="h-10 lg:h-14" />
          <p className="hidden max-w-md font-display text-xl font-semibold lg:block">
            Courses, assessments and grades for your college, in one place.
          </p>
          {painted && (
            <Suspense fallback={null}>
              <Scenery />
            </Suspense>
          )}
        </header>
        <main className="mx-auto flex w-full max-w-md flex-col gap-4">
          <div className="card auth-panel rise-in rounded-xl px-5 py-7 sm:px-8 sm:py-8">
            <div className="mb-6 text-center">
              {plain ? (
                <p className="text-sm font-semibold text-muted-foreground">
                  {hostKind === 'admin' ? 'JCS iLearn platform' : 'JCS iLearn'}
                </p>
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
              <h1 className="mt-4 text-2xl font-bold sm:text-[1.75rem]">{title}</h1>
              {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
            </div>
            {children}
          </div>
          {!plain && <PoweredBy className="auth-copy" />}
        </main>
      </div>
    </div>
  );
}
