import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { commonLoginOrigin } from '../../app/host';
import { Alert } from '../../shared/ui/alert';
import { useTenantInfo } from '../tenant/useTenantInfo';
import { AuthLayout } from './AuthLayout';
import { meKey } from './auth.api';
import { exchangeHandoff } from './common.api';

/**
 * Landing of the common sign-in on a college host: `/auth/handoff?code=...#n=<nonce>`. The code leaves the address bar at once (the code
 * is single use and short lived, the nonce never left the browser), then the pair is exchanged for a session on THIS host.
 */
export function HandoffPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const info = useTenantInfo();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // a development double render must not use the code twice
    started.current = true;
    const code = new URLSearchParams(window.location.search).get('code');
    const nonce = new URLSearchParams(window.location.hash.slice(1)).get('n');
    window.history.replaceState(null, '', '/auth/handoff');
    if (!code || !nonce) {
      setFailed(true);
      return;
    }
    exchangeHandoff(code, nonce)
      .then(async (me) => {
        qc.setQueryData(meKey, me);
        await navigate({ to: '/', replace: true });
      })
      .catch(() => setFailed(true));
  }, [qc, navigate]);

  if (failed) {
    const again = commonLoginOrigin();
    return (
      <AuthLayout title="We could not sign you in">
        <div className="space-y-4 text-sm">
          <Alert>This sign-in link has expired or was already used.</Alert>
          <a
            href={again ? `${again}/login` : '/login'}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-4 font-semibold text-primary-foreground"
          >
            Sign in again
          </a>
        </div>
      </AuthLayout>
    );
  }
  const name = info.data?.displayName;
  return (
    <AuthLayout title={name ? `Taking you to ${name}` : 'Taking you to your college'}>
      <p role="status" className="text-center text-sm text-muted-foreground">
        One moment…
      </p>
    </AuthLayout>
  );
}
