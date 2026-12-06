import type { CommonCollege, CommonColleges, LoginChallenge } from '@lms/backend/contracts';
import { lazy, Suspense, useState } from 'react';
import { describeError } from '../../shared/api/errors';
import { useSimpleForm } from '../../shared/forms/useSimpleForm';
import { Alert } from '../../shared/ui/alert';
import { BusyNotice } from '../../shared/ui/busy-notice';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';
import { MfaChallengeStep } from '../mfa/MfaChallengeStep';
import { AuthLayout } from './AuthLayout';
import { commonLogin, commonVerify } from './common.api';

const loadValidator = () => import('./auth.validators').then((m) => m.validateLogin);
// the college picker is a chunk of its own: only a person who reached it loads it
const CollegePicker = lazy(() =>
  import('./CollegePicker').then((m) => ({ default: m.CollegePicker })),
);

type Stage =
  | { kind: 'password' }
  | { kind: 'second'; step: LoginChallenge['step'] }
  | { kind: 'select'; colleges: CommonCollege[] };

/**
 * The one sign-in page on the main address (docs/adr/0027-common-login.md): email and password, the two-step code for those who
 * have it, and only then the colleges of the person. No session is created here; choosing a college hands the person to it.
 */
export function CommonLoginPage() {
  const [formError, setFormError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: 'password' });
  const [waiting, setWaiting] = useState(false);

  const form = useSimpleForm({
    initial: { email: '', password: '' },
    loadValidator,
    onSubmit: async (values) => {
      setFormError(null);
      try {
        const result = await commonLogin(values, (busy) => setWaiting(!!busy));
        if (result.step === 'select') setStage({ kind: 'select', colleges: result.colleges });
        else setStage({ kind: 'second', step: result.step });
      } catch (err) {
        setFormError(describeError(err));
      }
    },
  });
  const restart = () => setStage({ kind: 'password' });

  if (stage.kind === 'second') {
    return (
      <AuthLayout title={stage.step === 'totp' ? 'Two-step sign-in' : 'Check your email'}>
        <MfaChallengeStep
          step={stage.step}
          email={form.values.email.trim()}
          verify={(factor, onBusy) => commonVerify(factor, onBusy)}
          onSignedIn={async (r: CommonColleges) =>
            setStage({ kind: 'select', colleges: r.colleges })
          }
          onRestart={restart}
        />
      </AuthLayout>
    );
  }

  if (stage.kind === 'select') {
    return (
      <AuthLayout title="Choose your college">
        <Suspense fallback={<p role="status">Loading…</p>}>
          <CollegePicker colleges={stage.colleges} onRestart={restart} />
        </Suspense>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Use the email your invitation was sent to. You will choose your college next."
    >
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
        <p className="text-center text-sm text-muted-foreground">
          Forgot your password? Open your college's own sign-in page and use "Forgot your password".
        </p>
      </form>
    </AuthLayout>
  );
}
