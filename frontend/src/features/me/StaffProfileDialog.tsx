import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Button } from '../../shared/ui/button';
import { Dialog } from '../../shared/ui/dialog';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { CompletenessMeter, ExternalLink, Facts } from './ProfileParts';
import { getProfileCard, profileKeys } from './profile.api';

const cap = (s: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : null);

/**
 * A person's profile as staff may see it. The server decides what is in the card (the personal phone and e-mail only
 * while the member allows it); this component shows what it is sent and says plainly when something is withheld.
 * Opened through the class (instructors and assistants) or the college (administrators); both reads are audited.
 */
export default function StaffProfileDialog({
  userId,
  offeringId,
  name,
  onClose,
}: {
  userId: string | null;
  offeringId?: string | undefined;
  name: string;
  onClose: () => void;
}) {
  const open = userId !== null;
  const q = useQuery({
    queryKey: profileKeys.card(userId ?? '', offeringId),
    queryFn: ({ signal }) => getProfileCard(userId as string, offeringId, signal),
    enabled: open,
    staleTime: 30_000,
  });
  const c = q.data;
  const d = c?.details;
  const student = c?.profileType === 'student';
  const links: [string, ReactNode][] = d
    ? (
        [
          ['LinkedIn', d.linkedinUrl],
          ['GitHub', d.githubUrl],
          ['Portfolio', d.portfolioUrl],
          ['Resume', d.resumeUrl],
          ['Google Scholar', d.scholarUrl],
        ] as const
      )
        .filter(([, href]) => href !== null)
        .map(([k, href]) => [k, <ExternalLink key={k} href={href} />] as [string, ReactNode])
    : [];
  return (
    <Dialog open={open} onClose={onClose} title={name} wide>
      {q.isPending ? (
        <ListSkeleton rows={4} label="Loading the profile" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : c && d ? (
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">
            {cap(c.profileType) ?? 'Member'}
            {c.departmentName ? `, ${c.departmentName}` : ''}
          </p>
          <Facts
            rows={[
              ['College e-mail', c.email],
              ['Department', c.departmentName],
              ...(student
                ? ([
                    ['Register number', c.registerNumber],
                    ['Programme', c.programName],
                    ['Batch', c.batchLabel],
                    ['Section', c.sectionCode],
                    ['Current year', d.currentYear],
                  ] as const)
                : ([
                    ['Employee ID', c.employeeId],
                    ['Designation', c.designation],
                    ['Qualification', d.qualification],
                    ['Specialisation', d.specialisation],
                    [
                      'Experience',
                      d.yearsExperience === null ? null : `${d.yearsExperience} years`,
                    ],
                    ['Office', d.officeLocation],
                    ['Office hours', d.officeHours],
                  ] as const)),
              ['Phone', c.phone],
              ['Personal e-mail', d.personalEmail],
              ['ORCID', d.orcid],
            ]}
          />
          {!d.visibleToStaff && (
            <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
              This person keeps their phone and personal e-mail private.
            </p>
          )}
          {(d.skills.length > 0 || d.careerGoal || d.about || d.researchInterests) && (
            <Facts
              rows={[
                ['Career goal', d.careerGoal],
                ['Skills', d.skills.length > 0 ? d.skills.join(', ') : null],
                ['Research interests', d.researchInterests],
                ['About', d.about],
              ]}
            />
          )}
          {links.length > 0 && <Facts rows={links} />}
          <CompletenessMeter c={c.completeness} label="Profile completeness" />
          <p className="text-xs text-muted-foreground">
            Opening a profile is recorded in the audit log.
          </p>
        </div>
      ) : null}
      <div className="flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Dialog>
  );
}
