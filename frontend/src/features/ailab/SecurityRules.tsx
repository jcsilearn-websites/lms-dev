import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Card } from '../../shared/ui/layout';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { acceptRules, getRules, securityKeys } from './security.api';
import { securityMessage } from './words';

/**
 * The rules of engagement (ADR 0035): nothing of the Security Lab is requested until the member has accepted the CURRENT version. The server
 * enforces it on every route (403 security_rules_required); this screen is how a person accepts.
 */
export function RulesGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const box = useId();
  const [agreed, setAgreed] = useState(false);
  const rules = useQuery({
    queryKey: securityKeys.rules,
    queryFn: ({ signal }) => getRules(signal),
  });
  const accept = useMutation({
    mutationFn: (version: number) => acceptRules(version),
    onSuccess: (r) => {
      qc.setQueryData(securityKeys.rules, r);
      toast.success('Thank you. The Security Lab is open.');
    },
    onError: (e) => toast.error(securityMessage(e)),
  });
  if (rules.isPending) return <ListSkeleton rows={4} label="Loading the rules of engagement" />;
  if (rules.isError) return <ErrorState error={rules.error} onRetry={() => void rules.refetch()} />;
  const r = rules.data;
  if (r.accepted) return <>{children}</>;
  return (
    <Card title={r.title}>
      <Alert tone="info">
        Read these rules before you start. You only have to accept them once (again if they change).
      </Alert>
      <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
        {r.points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ol>
      <div className="mt-4 flex min-h-11 items-center gap-2">
        <input
          id={box}
          type="checkbox"
          className="size-5"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
        />
        <label htmlFor={box} className="text-sm font-semibold">
          I have read these rules and I agree to follow them
        </label>
      </div>
      <div className="mt-3">
        <Button
          loading={accept.isPending}
          disabled={!agreed}
          onClick={() => accept.mutate(r.version)}
        >
          Accept and continue
        </Button>
      </div>
    </Card>
  );
}
