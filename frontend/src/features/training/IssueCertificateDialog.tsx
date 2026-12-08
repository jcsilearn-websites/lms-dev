import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { Dialog } from '../../shared/ui/dialog';
import { toast } from '../../shared/ui/toast';
import { issueCertificate } from './training.api';

/** Every certificate list, whatever its filter: a prefix of their query keys. */
export const CERTIFICATE_LISTS = ['training', 'certificates'] as const;

/** Approve and issue one certificate: the first one of a learner, or a new one after a revocation (`replaces` = the revoked number). */
export function IssueCertificateDialog({
  programId,
  membershipId,
  name,
  programTitle,
  replaces,
  onClose,
}: {
  programId: string;
  membershipId: string;
  name: string;
  programTitle?: string;
  replaces?: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  // one key per intended certificate: a repeated press or a retry can never issue two
  const [requestKey] = useState(() => crypto.randomUUID());
  const issue = useMutation({
    mutationFn: () => issueCertificate(programId, membershipId, requestKey),
    onSuccess: async (now) => {
      toast.success(
        now.status === 'pending_platform'
          ? `Certificate ${now.code} waits for platform approval.`
          : `${name} now holds certificate ${now.code}.`,
      );
      onClose();
      await qc.invalidateQueries({ queryKey: CERTIFICATE_LISTS });
    },
  });
  const failed = issue.error;
  const title = replaces ? `Issue a new certificate to ${name}` : `Issue a certificate to ${name}`;
  return (
    <Dialog open onClose={onClose} title={title}>
      <p className="text-sm text-muted-foreground">
        {programTitle ? `${programTitle}. ` : ''}The completion rules are checked against the
        learner's results of today.
        {replaces ? ` The new certificate has its own number; ${replaces} stays revoked.` : ''} If
        the learner already holds a valid one for this program, no second one is made.
      </p>
      {failed && (
        <div role="alert" className="text-sm text-danger">
          <p>{describeError(failed)}</p>
          {failed instanceof ApiError && failed.details.length > 0 && (
            <ul className="list-disc pl-5">
              {failed.details.map((d) => (
                <li key={d.path}>{d.message}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={issue.isPending}>
          Cancel
        </Button>
        <Button onClick={() => issue.mutate()} loading={issue.isPending}>
          Issue certificate
        </Button>
      </div>
    </Dialog>
  );
}
