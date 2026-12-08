import type { CertificateDto } from '@lms/backend/contracts';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { Dialog } from '../../shared/ui/dialog';
import { Badge, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { usePermissions } from '../auth/useMe';
import { CERTIFICATE_LISTS, IssueCertificateDialog } from './IssueCertificateDialog';
import { LoadMore, useWrite } from './parts';
import { certificateDownload, certificates, keys, revokeCertificate } from './training.api';

const STATUS: Record<
  CertificateDto['status'],
  { text: string; tone: 'success' | 'warning' | 'danger' }
> = {
  issued: { text: 'Signed and valid', tone: 'success' },
  pending_platform: { text: 'Waiting for platform approval', tone: 'warning' },
  revoked: { text: 'Revoked', tone: 'danger' },
};
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'medium' });

function RevokeDialog({ c, onClose }: { c: CertificateDto; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const revoke = useWrite(
    () => revokeCertificate(c.id, reason.trim()),
    `The certificate of ${c.holderName} is revoked.`,
    [CERTIFICATE_LISTS],
    onClose,
  );
  return (
    <Dialog open onClose={onClose} title={`Revoke the certificate of ${c.holderName}`}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim()) revoke.mutate(undefined);
        }}
      >
        <p className="text-sm text-muted-foreground">
          {c.programTitle}, number {c.code}. The public check will say that it is revoked. This
          cannot be undone; a new certificate can be issued afterwards.
        </p>
        <label className="block space-y-1 text-sm font-semibold">
          Reason (required; administrators only)
          <textarea
            rows={3}
            maxLength={1000}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="block w-full rounded-md border border-input bg-surface p-2 text-base font-normal sm:text-sm"
          />
        </label>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} disabled={revoke.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="danger"
            disabled={!reason.trim()}
            loading={revoke.isPending}
          >
            Revoke certificate
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function CertificatesPage() {
  const { has } = usePermissions();
  const [status, setStatus] = useState('');
  const [revoking, setRevoking] = useState<CertificateDto | null>(null);
  const [reissuing, setReissuing] = useState<CertificateDto | null>(null);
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
        description="Every certificate is signed when it is issued, and the public check verifies that signature. A certificate is never changed or deleted: it can be revoked, and a new one issued. The layout of the PDF is the same for every college."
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
                  {c.programTitle} · {c.level} · {c.code} · {day(c.issuedAt)}
                </p>
                {c.revokedAt && (
                  <p className="break-words text-sm text-muted-foreground">
                    Revoked {day(c.revokedAt)}: {c.revokeReason}
                  </p>
                )}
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
                {c.status !== 'revoked' && has('certificate.revoke') && (
                  <Button
                    variant="secondary"
                    onClick={() => setRevoking(c)}
                    aria-label={`Revoke certificate ${c.code} of ${c.holderName}`}
                  >
                    Revoke
                  </Button>
                )}
                {c.status === 'revoked' && has('certificate.approve') && (
                  <Button
                    variant="secondary"
                    onClick={() => setReissuing(c)}
                    aria-label={`Issue a new certificate to ${c.holderName} in place of ${c.code}`}
                  >
                    Re-issue
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <LoadMore list={list} />
      {revoking && <RevokeDialog c={revoking} onClose={() => setRevoking(null)} />}
      {reissuing && (
        <IssueCertificateDialog
          programId={reissuing.programId}
          membershipId={reissuing.membershipId}
          name={reissuing.holderName}
          programTitle={reissuing.programTitle}
          replaces={reissuing.code}
          onClose={() => setReissuing(null)}
        />
      )}
    </div>
  );
}
