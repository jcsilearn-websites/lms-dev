import { ProductLogo } from '../../shared/ui/brand';

/** Shown on a college host that does not exist or is suspended (the API answers 404 tenant_not_found). */
export function TenantNotFound() {
  return (
    <main className="auth-backdrop flex min-h-screen flex-col items-center justify-center gap-6 p-4 text-center">
      <div className="card rise-in max-w-md rounded-xl px-6 py-9">
        <ProductLogo className="h-9" />
        <h1 className="mt-6 text-2xl font-bold">We could not find this college</h1>
        <p className="mt-2 text-muted-foreground">
          The address may be mistyped, or the college is not active right now. Check the link you
          were given, or contact your college administrator.
        </p>
      </div>
    </main>
  );
}
