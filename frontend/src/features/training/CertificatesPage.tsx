import type { CertificateDto } from '@lms/backend/contracts';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { Badge, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { LoadMore } from './parts';
import { certificateDownload, certificates, keys } from './training.api';

const STATUS: Record<
  CertificateDto['status'],
  { text: string; tone: 'success' | 'warning' | 'danger' }
> = {
  issued: { text: 'Signed and valid', tone: 'success' },
  pending_platform: { text: 'Waiting for platform approval', tone: 'warning' },
  revoked: { text: 'Revoked', tone: 'danger' },
};

export function CertificatesPage() {
  const [status, setStatus] = useState('');
  const list = useInfiniteQuery({
    queryKey: keys.certificates(status),
    queryFn: ({ pageParam, signal }) => certificates(status, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const download = useMutation({
    mutationFn: (id: string) => certificateDownload(id),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (err) => toast.error(describeError(err)),
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Certificates"
        description="Every certificate is signed when it is issued, and the public check verifies that signature. The layout of the PDF is the same for every college and cannot be edited here."
      />
      <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All</option>
        <option value="issued">Signed and valid</option>
        <option value="pending_platform">Waiting for platform approval</option>
        <option value="revoked">Revoked</option>
      </Select>
      {list.isPending ? (
        <ListSkeleton rows={4} label="Loading certificates" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="No certificates here" />
      ) : (
        <ul className="space-y-2">
          {rows.map((c) => (
            <li
              key={c.id}
              className="card flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="break-words font-semibold">{c.holderName}</p>
                <p className="break-words text-sm text-muted-foreground">
                  {c.programTitle} · {c.level} · {c.code} ·{' '}
                  {new Date(c.issuedAt).toLocaleDateString('en-GB', { dateStyle: 'medium' })}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].text}</Badge>
                <a
                  href={`/verify/${c.code}`}
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline"
                  aria-label={`Public check of the certificate of ${c.holderName}`}
                >
                  Public check
                </a>
                {c.status === 'issued' && (
                  <Button
                    variant="secondary"
                    onClick={() => download.mutate(c.id)}
                    aria-label={`Download the PDF certificate of ${c.holderName}`}
                  >
                    PDF
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <LoadMore list={list} />
    </div>
  );
}
