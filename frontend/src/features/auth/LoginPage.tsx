import type { MeResponse } from '@lms/backend/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { lazy, Suspense, useState } from 'react';
import { describeError } from '../../shared/api/errors';
import { useSimpleForm } from '../../shared/forms/useSimpleForm';
import { Alert } from '../../shared/ui/alert';
import { BusyNotice } from '../../shared/ui/busy-notice';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';
import { safeRedirect } from '../../shared/utils/redirect';
import { AuthLayout } from './AuthLayout';
import { login, meKey } from './auth.api';

const loadValidator = () => import('./auth.validators').then((m) => m.validateLogin);
// the second step is a chunk of its own: only a person who is asked for it loads it
const MfaChallengeStep = lazy(() =>
  import('../mfa/MfaChallengeStep').then((m) => ({ default: m.MfaChallengeStep })),
);

export function LoginPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { redirect?: unknown };
  const [formError, setFormError] = useState<string | null>(null);
  const [second, setSecond] = useState<'totp' | 'enrol_email' | null>(null);
  const [waiting, setWaiting] = useState(false);

  const signedIn = async (me: MeResponse) => {
    qc.setQueryData(meKey, me);
    await navigate({ to: safeRedirect(search.redirect) ?? '/', replace: true });
  };

  const form = useSimpleForm({
    initial: { email: '', password: '' },
    loadValidator,
    onSubmit: async (values) => {
      setFormError(null);
      try {
        const result = await login(values, (busy) => setWaiting(!!busy));
        if ('step' in result) setSecond(result.step);
        else await signedIn(result);
      } catch (err) {
        setFormError(describeError(err));
      }
    },
  });

  if (second) {
    return (
      <AuthLayout title={second === 'totp' ? 'Two-step sign-in' : 'Check your email'}>
        <Suspense fallback={<p role="status">Loading…</p>}>
          <MfaChallengeStep
            step={second}
            email={form.values.email.trim()}
            onSignedIn={signedIn}
            onRestart={() => setSecond(null)}
          />
        </Suspense>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Sign in" subtitle="Welcome back. Use the email your invitation was sent to.">
      <form onSubmit={form.submit} noValidate className="space-y-4">
        <Field
          label="Email"
          type="email"
          autoComplete="username"
          inputMode="email"
          placeholder="you@college.edu"
          error={form.errors.email}
          {...form.field('email')}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          error={form.errors.password}
          {...form.field('password')}
        />
        {formError && <Alert>{formError}</Alert>}
        {waiting && <BusyNotice />}
        <Button type="submit" variant="accent" className="w-full" loading={form.submitting}>
          Sign in
        </Button>
        <p className="text-center text-sm">
          <Link
            to="/forgot-password"
            className="inline-flex min-h-11 items-center font-semibold text-primary underline"
          >
            Forgot your password?
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
