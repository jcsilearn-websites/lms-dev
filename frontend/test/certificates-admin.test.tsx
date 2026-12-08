import type { CertificateDto } from '@lms/backend/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render';
import { API, adminMe, errorBody, memberMe, mockSignedIn, server } from './server';

// Certificates: an administrator revokes with a reason that is required, issues again after a revocation, and the holder sees "revoked".

const id = (n: number) => `00000000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const AT = '2027-03-01T09:00:00.000Z';
const certificate = (over: Partial<CertificateDto> = {}): CertificateDto => ({
  id: id(1),
  programId: id(2),
  programTitle: 'Employability',
  batchId: id(3),
  membershipId: id(4),
  holderName: 'Asha',
  level: 'Gold',
  code: 'AAAA-BBBB-CCCC-DDDD-E',
  status: 'issued',
  issuedAt: AT,
  platformApprovedAt: null,
  revokedAt: null,
  revokeReason: null,
  pdfState: 'ready',
  verifyUrl: 'https://learn.example/verify/AAAABBBBCCCCDDDDE',
  ...over,
});
const revoked = certificate({ status: 'revoked', revokedAt: AT, revokeReason: 'wrong learner' });
const admin = (...extra: string[]) => ({
  ...adminMe,
  permissions: [...adminMe.permissions, 'certificate.read', ...extra],
});
const listing = (items: CertificateDto[]) =>
  http.get(`${API}/certificates`, () => HttpResponse.json({ items, nextCursor: null }));

describe('certificates for administrators', () => {
  it('revokes only with a reason, and sends it trimmed', async () => {
    mockSignedIn(admin('certificate.revoke'));
    const sent: unknown[] = [];
    server.use(
      listing([certificate()]),
      http.post(`${API}/certificates/${id(1)}/revoke`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(revoked);
      }),
    );
    const { user } = renderApp('/training/certificates');
    await user.click(
      await screen.findByRole('button', { name: /^Revoke certificate AAAA.* of Asha$/ }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Revoke the certificate of Asha' });
    const confirm = within(dialog).getByRole('button', { name: 'Revoke certificate' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox'), '   ');
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox'), 'wrong learner  ');
    await user.click(confirm);
    await waitFor(() => expect(sent).toEqual([{ reason: 'wrong learner' }]));
  });

  it('shows the reason of a revoked one and issues again with one request key, saying why when it cannot', async () => {
    mockSignedIn(admin('certificate.approve'));
    const keys: string[] = [];
    server.use(
      listing([revoked]),
      http.post(
        `${API}/training-programs/${id(2)}/learners/${id(4)}/certificate`,
        async ({ request }) => {
          keys.push(((await request.json()) as { requestKey: string }).requestKey);
          if (keys.length > 1)
            return HttpResponse.json(certificate({ id: id(9), code: 'NEWN-EWNE-WNEW-NEWN-E' }), {
              status: 201,
            });
          const body = errorBody('not_eligible', 'The completion rules are not met');
          return HttpResponse.json(
            {
              error: {
                ...body.error,
                details: [{ path: 'finalPassed', message: 'The final is not passed' }],
              },
            },
            { status: 409 },
          );
        },
      ),
    );
    const { user } = renderApp('/training/certificates');
    expect(await screen.findByText(/wrong learner/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Revoke certificate/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Issue a new certificate to Asha/ }));
    const dialog = screen.getByRole('dialog', { name: 'Issue a new certificate to Asha' });
    await user.click(within(dialog).getByRole('button', { name: 'Issue certificate' }));
    expect(await within(dialog).findByText('The final is not passed')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Issue certificate' }));
    expect(await screen.findByText(/now holds certificate NEWN/)).toBeInTheDocument();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('offers neither action to someone who may only read', async () => {
    mockSignedIn(admin());
    server.use(listing([certificate(), { ...revoked, id: id(8) }]));
    renderApp('/training/certificates');
    expect(await screen.findByText(/wrong learner/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Revoke certificate/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Issue a new/ })).not.toBeInTheDocument();
  });
});

describe('the holder', () => {
  it('sees a revoked certificate as revoked, without a reason, link or download', async () => {
    mockSignedIn(memberMe);
    server.use(
      http.get(`${API}/me/certificates`, () =>
        HttpResponse.json({
          items: [certificate({ status: 'revoked', revokedAt: AT })],
          nextCursor: null,
        }),
      ),
    );
    renderApp('/learn/certificates');
    expect(await screen.findByText(/It is no longer valid/)).toBeInTheDocument();
    expect(screen.getByText('Revoked')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Download PDF/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Copy verification link/ }),
    ).not.toBeInTheDocument();
  });
});

describe('the first certificate, from the batch', () => {
  it('is offered per learner to those who may approve', async () => {
    mockSignedIn(admin('certificate.approve', 'training.read'));
    let sent = 0;
    server.use(
      http.get(`${API}/training-batches/${id(3)}`, () =>
        HttpResponse.json({
          id: id(3),
          programId: id(2),
          name: 'Morning',
          startDate: '2027-01-04',
          status: 'running',
          learnerCount: 1,
          trainerCount: 0,
        }),
      ),
      http.get(`${API}/training-batches/${id(3)}/trainers`, () => HttpResponse.json({ items: [] })),
      http.get(`${API}/training-batches/${id(3)}/learners`, () =>
        HttpResponse.json({
          items: [
            {
              membershipId: id(4),
              name: 'Asha',
              email: 'a@x.test',
              status: 'active',
              enrolledAt: AT,
            },
          ],
          nextCursor: null,
        }),
      ),
      http.post(`${API}/training-programs/${id(2)}/learners/${id(4)}/certificate`, () => {
        sent += 1;
        return HttpResponse.json(certificate(), { status: 201 });
      }),
    );
    const { user } = renderApp(`/training/batches/${id(3)}`);
    await user.click(await screen.findByRole('button', { name: 'Issue a certificate to Asha' }));
    const dialog = screen.getByRole('dialog', { name: 'Issue a certificate to Asha' });
    await user.click(within(dialog).getByRole('button', { name: 'Issue certificate' }));
    expect(await screen.findByText(/now holds certificate AAAA/)).toBeInTheDocument();
    expect(sent).toBe(1);
  });
});
