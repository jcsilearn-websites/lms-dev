import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { api } from '../../shared/api/client';
import { Icon } from '../../shared/ui/icon';
import { SealCheckIcon, SealWarningIcon } from '../../shared/ui/icons';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';

// PUBLIC: no session, no shell. It shows exactly what the API returns and nothing else. A mistyped number and an unknown one get the
// same words (the API answers them the same), so the page gives nobody a hint about which numbers exist.

interface Verdict {
  status: 'valid' | 'revoked' | 'not_found' | 'invalid';
  holder?: string;
  program?: string;
  level?: string;
  college?: string;
  issuedAt?: string;
  revokedAt?: string;
  percent?: number;
}

const date = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'long' });

function Result({ v }: { v: Verdict }) {
  const valid = v.status === 'valid';
  const known = valid || v.status === 'revoked';
  const title = valid
    ? 'This certificate is valid'
    : v.status === 'revoked'
      ? 'This certificate has been revoked'
      : 'No certificate was found';
  const rows: [string, string | undefined][] = [
    ['Awarded to', v.holder],
    ['Program', v.program],
    ['Level', v.level],
    ['College', v.college],
    ['Issued', v.issuedAt && date(v.issuedAt)],
    ['Revoked', v.revokedAt && date(v.revokedAt)],
    ['Score', v.percent === undefined ? undefined : `${v.percent}%`],
  ];
  return (
    <div className="card p-6">
      <p className="mb-4 flex items-center gap-3" role="status">
        <Icon
          icon={valid ? SealCheckIcon : SealWarningIcon}
          size="xl"
          className={valid ? 'text-success' : 'text-danger'}
        />
        <strong className="text-lg">{title}</strong>
      </p>
      {known ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {rows
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          Check the number and try again. It is printed on the certificate.
        </p>
      )}
    </div>
  );
}

export function VerifyPage() {
  const { code } = useParams({ strict: false }) as { code: string };
  const q = useQuery({
    queryKey: ['verify', code],
    queryFn: ({ signal }) =>
      api<Verdict>(`/certificates/verify/${encodeURIComponent(code.slice(0, 64))}`, {
        signal,
        anonymousOk: true,
      }),
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <main className="mx-auto max-w-lg px-4 py-10">
      <h1 className="mb-4 text-2xl font-bold">Certificate check</h1>
      {q.isPending ? (
        <ListSkeleton rows={3} label="Checking the certificate" />
      ) : q.isError ? (
        <ErrorState
          title="The check could not be made"
          error={q.error}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <Result v={q.data} />
      )}
    </main>
  );
}
