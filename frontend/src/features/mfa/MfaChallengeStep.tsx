import { useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { CodeForm, type SecondFactor } from '../../shared/mfa/CodeForm';
import { Alert } from '../../shared/ui/alert';
import { BusyNotice } from '../../shared/ui/busy-notice';
import { Button } from '../../shared/ui/button';
import { verifySecondFactor } from './mfa.api';

/**
 * The second step of a sign-in, on the login page after the password: either the code (the challenge cookie is set), or "a
 * link was e-mailed" for a person who has to set two-step sign-in up first.
 */
export function MfaChallengeStep({
  step,
  email,
  onSignedIn,
  onRestart,
  verify,
}: {
  step: 'totp' | 'enrol_email';
  email: string;
  // the college page hands over a MeResponse, the common page the list of colleges (the component is lazy: no generics survive)
  // biome-ignore lint/suspicious/noExplicitAny: see above
  onSignedIn: (result: any) => Promise<void>;
  onRestart: () => void;
  /** the common sign-in page sends the code to its own route; the default is the college / admin one */
  verify?: (factor: SecondFactor, onBusy: (busy: unknown) => void) => Promise<unknown>;
}) {
  const [ended, setEnded] = useState(false);
  const [waiting, setWaiting] = useState(false);

  if (step === 'enrol_email') {
    return (
      <div className="space-y-4 text-sm">
        <Alert tone="info">
          Your account needs two-step sign-in, and it is not set up yet. We sent a link to{' '}
          <strong className="break-all">{email}</strong>.
        </Alert>
        <p>
          Open the link within 30 minutes. You will be asked for your password again, and then to
          add an authenticator app on your phone.
        </p>
        <Button variant="secondary" className="w-full" onClick={onRestart}>
          Back to sign in
        </Button>
      </div>
    );
  }

  if (ended) {
    return (
      <div className="space-y-4 text-sm">
        <Alert>This sign-in attempt has ended. Sign in with your password again.</Alert>
        <Button className="w-full" onClick={onRestart}>
          Start again
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <Alert tone="success">Your password was right. One more step.</Alert>
      <CodeForm
        submitLabel="Sign in"
        onSubmit={async (factor) => {
          const onBusy = (busy: unknown) => setWaiting(!!busy);
          await onSignedIn(
            await (verify ?? (verifySecondFactor as unknown as NonNullable<typeof verify>))(
              factor,
              onBusy,
            ),
          );
        }}
        onError={(err) => {
          if (err instanceof ApiError && err.code === 'mfa_challenge_invalid') {
            setEnded(true);
            return true;
          }
          return false;
        }}
      />
      {waiting && <BusyNotice />}
      <p className="text-center text-sm">
        <button type="button" className="min-h-11 text-primary underline" onClick={onRestart}>
          Back to sign in
        </button>
      </p>
    </div>
  );
}
