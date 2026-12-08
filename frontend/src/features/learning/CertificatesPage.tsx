import type { CertificateDto } from '@lms/backend/contracts';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { Icon } from '../../shared/ui/icon';
import { CertificateIcon, CopyIcon, DownloadSimpleIcon } from '../../shared/ui/icons';
import { Badge, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { certificateDownload, learningKeys, myCertificates } from './learning.api';

const STATUS: Record<
  CertificateDto['status'],
  { text: string; tone: 'success' | 'warning' | 'danger' }
> = {
  issued: { text: 'Issued', tone: 'success' },
  pending_platform: { text: 'Waiting for final approval', tone: 'warning' },
  revoked: { text: 'Revoked', tone: 'danger' },
};
/** why there is no download button, when there is none */
const PDF_NOTE: Partial<Record<CertificateDto['pdfState'], string>> = {
  none: 'The PDF is not made yet.',
  pending: 'The PDF is being made. Look again in a minute.',
  failed: 'The PDF could not be made. Ask your college office.',
  purged: 'The PDF is no longer kept. Ask your college office.',
};

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Verification link copied.');
  } catch {
    toast.error('Could not copy. Select the link and copy it by hand.');
  }
}

function Certificate({ c }: { c: CertificateDto }) {
  const download = useMutation({
    mutationFn: () => certificateDownload(c.id),
    onSuccess: (link) => window.location.assign(link.url),
    onError: (err) => toast.error(describeError(err)),
  });
  const status = STATUS[c.status];
  return (
    <li className="card space-y-2 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-lg font-semibold">{c.programTitle}</h2>
        <Badge tone={status.tone}>{status.text}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {c.level}, issued to {c.holderName} on {new Date(c.issuedAt).toLocaleDateString('en-GB')}.
        Number {c.code}
      </p>
      {c.status === 'revoked' && (
        <p className="text-sm">
          Revoked{c.revokedAt ? ` on ${new Date(c.revokedAt).toLocaleDateString('en-GB')}` : ''}. It
          is no longer valid. Your college office can tell you why.
        </p>
      )}
      {c.status === 'issued' && (
        <>
          <p className="text-sm break-all">
            Anyone can check it at{' '}
            <a href={c.verifyUrl} className="text-primary underline">
              {c.verifyUrl}
            </a>
          </p>
          <div className="flex flex-wrap gap-2">
            {c.pdfState === 'ready' && (
              <Button
                loading={download.isPending}
                onClick={() => download.mutate()}
                aria-label={`Download PDF for ${c.programTitle}`}
              >
                <Icon icon={DownloadSimpleIcon} size="sm" />
                Download PDF
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => void copy(c.verifyUrl)}
              aria-label={`Copy verification link for ${c.programTitle}`}
            >
              <Icon icon={CopyIcon} size="sm" />
              Copy verification link
            </Button>
          </div>
          {PDF_NOTE[c.pdfState] && (
            <p className="text-sm text-muted-foreground">{PDF_NOTE[c.pdfState]}</p>
          )}
        </>
      )}
    </li>
  );
}

/** My certificates. */
export function CertificatesPage() {
  const q = useInfiniteQuery({
    queryKey: learningKeys.certificates,
    queryFn: ({ pageParam, signal }) => myCertificates(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="max-w-3xl">
      <PageHeader title="My certificates" description="Certificates you have earned." />
      {q.isPending ? (
        <ListSkeleton rows={2} label="Loading your certificates" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={CertificateIcon}
          title="No certificate yet"
          description="A certificate appears here when your college approves it."
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((c) => (
            <Certificate key={c.id} c={c} />
          ))}
        </ul>
      )}
      {q.hasNextPage && (
        <Button
          variant="secondary"
          className="mt-3"
          loading={q.isFetchingNextPage}
          onClick={() => void q.fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </div>
  );
}
