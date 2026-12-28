import type { CertificateDto } from '@lms/backend/contracts';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { type Column, DataTable } from '../../shared/ui/data-table';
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
  issued: { text: 'Valid', tone: 'success' },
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

/** Download and copy, where the certificate is valid; why there is no PDF, when there is none. */
function Actions({ c }: { c: CertificateDto }) {
  const download = useMutation({
    mutationFn: () => certificateDownload(c.id),
    onSuccess: (link) => window.location.assign(link.url),
    onError: (err) => toast.error(describeError(err)),
  });
  if (c.status !== 'issued') return null;
  return (
    <div className="space-y-1">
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
    </div>
  );
}

const COLUMNS: Column<CertificateDto>[] = [
  {
    header: 'Certificate',
    cell: (c) => (
      <>
        <h3 className="font-sans text-sm font-semibold">{c.programTitle}</h3>
        <p className="text-[0.8125rem] text-muted-foreground">
          {c.level}, issued to {c.holderName}
        </p>
        {c.status === 'revoked' && (
          <p className="text-[0.8125rem]">
            Revoked{c.revokedAt ? ` on ${new Date(c.revokedAt).toLocaleDateString('en-GB')}` : ''}.
            It is no longer valid. Your college office can tell you why.
          </p>
        )}
        {c.status === 'issued' && (
          <p className="break-all text-[0.8125rem]">
            Anyone can check it at{' '}
            <a href={c.verifyUrl} className="text-link underline">
              {c.verifyUrl}
            </a>
          </p>
        )}
      </>
    ),
  },
  { header: 'Issued', mono: true, cell: (c) => new Date(c.issuedAt).toLocaleDateString('en-GB') },
  { header: 'Number', mono: true, className: 'break-all', cell: (c) => c.code },
  {
    header: 'Status',
    cell: (c) => <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].text}</Badge>,
  },
];

/** The certificates I have earned, as a table: the certificate page and a section of the record. */
export function CertificateTable() {
  const q = useInfiniteQuery({
    queryKey: learningKeys.certificates,
    queryFn: ({ pageParam, signal }) => myCertificates(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  if (q.isPending) return <ListSkeleton rows={2} label="Loading your certificates" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (rows.length === 0)
    return (
      <EmptyState
        icon={CertificateIcon}
        title="No certificate yet"
        description="A certificate appears here when your college approves it."
      />
    );
  return (
    <div>
      <DataTable
        caption="My certificates"
        columns={COLUMNS}
        rows={rows}
        rowKey={(c) => c.id}
        actions={(c) => <Actions c={c} />}
      />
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

export function CertificatesPage() {
  return (
    <div className="max-w-[70rem]">
      <PageHeader
        label="Learner record"
        title="My certificates"
        description="Certificates you have earned."
      />
      <CertificateTable />
    </div>
  );
}
