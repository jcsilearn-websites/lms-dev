import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../../test/fakes';
import { ctx, fakeAudit, member, platformCtx, TENANT, USER } from '../../../../test/unit-ctx';
import { generateCertificateCode } from '../../../core/certificate-code';
import type { ErasureLedger } from '../../../core/erasure-ledger';
import { ForbiddenError } from '../../../core/errors';
import { createKeyRing, seal } from '../../../core/keyring';
import type { StorageProvider } from '../../../core/storage';
import { newId } from '../../../core/uuid';
import {
  CertificateBusyError,
  CertificateNotFoundError,
  CertificateNotIssuedError,
  CertificateRequestKeyReusedError,
  CertificateRevokedError,
  NotEligibleError,
  PdfNotReadyError,
} from '../certificates.errors';
import type { CertificatesRepository } from '../certificates.repository';
import { createCertificatesService, signedPayload } from '../certificates.service';

const ring = createKeyRing({
  purpose: 'certificate',
  entries: [{ kid: 'k1', secret: 's'.repeat(32) }],
  legacyKey: null,
});
const PROGRAM = newId();
const MEMBER = newId();
const NOW = new Date('2027-02-03T04:05:06.000Z');
const row = (over: Record<string, unknown> = {}) => ({
  id: newId(),
  program_id: PROGRAM,
  program_title: 'P',
  batch_id: newId(),
  membership_id: MEMBER,
  holder_name: 'H',
  level: 'Gold',
  code: generateCertificateCode(),
  status: 'issued',
  issued_at: NOW,
  revoke_reason: 'private',
  pdf_state: 'ready',
  pdf_key: 'k',
  ...over,
});
const eligible = { eligible: true, evaluationId: newId(), rules: [] };

function make(
  repo: Record<string, unknown>,
  evaluate: () => Promise<unknown> = async () => eligible,
  storage: Record<string, unknown> = {},
  ledger: Record<string, unknown> = {},
) {
  const audit = fakeAudit();
  const log = { warn: vi.fn() };
  const service = createCertificatesService({
    db: fakeDb(),
    certificatesRepo: repo as unknown as CertificatesRepository,
    auditService: audit,
    programsService: { evaluate: vi.fn(evaluate) as never },
    storage: storage as unknown as StorageProvider,
    ring,
    ledger: ledger as unknown as ErasureLedger,
    config: { verifyOrigin: 'https://x.test', purgeBatch: 2 },
    clock: () => NOW,
    log,
  });
  return { service, audit, log };
}
const approve = (s: ReturnType<typeof make>['service']) =>
  s.approve(ctx(), PROGRAM, MEMBER, newId());

describe('approval', () => {
  it('is closed to a member', async () => {
    const { service } = make({});
    await expect(service.approve(member(), PROGRAM, MEMBER, newId())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(service.list(member(), {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.revoke(member(), newId(), 'r')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('replays a known request key and refuses it for another learner', async () => {
    const issue = vi.fn();
    const same = make({ byRequestKey: vi.fn(async () => row()), issue });
    await expect(approve(same.service)).resolves.toMatchObject({ created: false });
    const other = make({ byRequestKey: vi.fn(async () => row({ membership_id: newId() })), issue });
    await expect(approve(other.service)).rejects.toBeInstanceOf(CertificateRequestKeyReusedError);
    expect(issue).not.toHaveBeenCalled();
  });

  it('names the failing rules of an ineligible learner and issues nothing', async () => {
    const issue = vi.fn();
    const { service } = make({ byRequestKey: vi.fn(async () => null), issue }, async () => ({
      eligible: false,
      rules: [
        { rule: 'learning', passed: false, reason: 'below 85' },
        { rule: 'final', passed: true, reason: 'ok' },
      ],
    }));
    const err = await approve(service).catch((e) => e);
    expect(err).toBeInstanceOf(NotEligibleError);
    expect(err.details).toEqual([{ path: 'learning', message: 'below 85' }]);
    expect(issue).not.toHaveBeenCalled();
  });

  it('signs again when the data changed under it, at most three times', async () => {
    const results = [{ result: 'stale' }, { result: 'ok', id: 'c1' }];
    const issue = vi.fn(async () => results.shift());
    const retried = make({
      byRequestKey: vi.fn(async () => null),
      issue,
      get: vi.fn(async () => row()),
    });
    await expect(approve(retried.service)).resolves.toMatchObject({ created: true });
    expect(issue).toHaveBeenCalledTimes(2);
    const always = vi.fn(async () => ({ result: 'stale' }));
    const busy = make({ byRequestKey: vi.fn(async () => null), issue: always });
    await expect(approve(busy.service)).rejects.toBeInstanceOf(CertificateBusyError);
    expect(always).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['forbidden', 'forbidden'],
    ['request_key_reused', 'request_key_reused'],
    ['not_active', 'learner_not_active'],
    ['not_enrolled', 'learner_not_enrolled'],
    ['program_not_found', 'certificate_not_found'],
  ])('maps the database answer %s to %s', async (result, code) => {
    const { service } = make({
      byRequestKey: vi.fn(async () => null),
      issue: vi.fn(async () => ({ result })),
    });
    await expect(approve(service)).rejects.toMatchObject({ code });
  });

  it('shows the revoke reason to administrators and never to the holder', async () => {
    const list = vi.fn(async () => [row({ status: 'revoked' })]);
    const { service } = make({ list });
    expect((await service.list(ctx(), {})).items[0]?.revokeReason).toBe('private');
    expect((await service.listMine(member(), {})).items[0]?.revokeReason).toBeNull();
    expect(list).toHaveBeenLastCalledWith(
      expect.anything(),
      TENANT,
      expect.objectContaining({ userId: USER }),
    );
  });
});

describe('download', () => {
  const target = { createDownloadTarget: vi.fn(async () => ({ url: 'u', expiresAt: NOW })) };

  it.each([
    [{ status: 'revoked' }, CertificateRevokedError],
    [{ status: 'pending_platform' }, CertificateNotIssuedError],
    [{ pdf_state: 'pending' }, PdfNotReadyError],
    [{ pdf_key: null }, PdfNotReadyError],
  ])('refuses %j and writes no audit row', async (over, error) => {
    const { service, audit } = make({ get: vi.fn(async () => row(over)) });
    await expect(service.downloadLink(ctx(), newId(), false)).rejects.toBeInstanceOf(error);
    expect(audit.recordIn).not.toHaveBeenCalled();
  });

  it('reads the holder route with the caller id and audits who fetched it', async () => {
    const get = vi.fn(async () => row());
    const { service, audit } = make({ get }, undefined, target);
    await service.downloadLink(member(), 'c', true);
    expect(get).toHaveBeenCalledWith(expect.anything(), TENANT, 'c', USER);
    expect(audit.recordIn.mock.calls[0]?.[2].metadata).toEqual({ by: 'owner' });
  });

  it('is 404 for a certificate that is not there', async () => {
    const { service } = make({ get: vi.fn(async () => null) });
    await expect(service.downloadLink(ctx(), newId(), false)).rejects.toBeInstanceOf(
      CertificateNotFoundError,
    );
  });
});

describe('public verification', () => {
  const code = generateCertificateCode();
  const facts = {
    code,
    tenantId: TENANT,
    programId: PROGRAM,
    membershipId: MEMBER,
    evaluationId: newId(),
    issuedAt: NOW,
  };
  const stored = {
    ...facts,
    issuedAt: NOW.toISOString(),
    signature: seal(ring, 'certificate', signedPayload(facts)),
    status: 'issued',
    holder: 'H',
    program: 'P',
    level: 'Gold',
    college: 'C',
    percent: null,
  };
  const answering = (over: Record<string, unknown>) =>
    make({ verify: vi.fn(async () => ({ ...stored, ...over })) });

  it('answers the same for a typo, an unknown number and a pending certificate', async () => {
    const verify = vi.fn(async () => null);
    const unknown = make({ verify });
    await expect(unknown.service.verify('not-a-code')).resolves.toEqual({ status: 'not_found' });
    expect(verify).not.toHaveBeenCalled();
    await expect(unknown.service.verify(code)).resolves.toEqual({ status: 'not_found' });
    await expect(answering({ status: 'pending_platform' }).service.verify(code)).resolves.toEqual({
      status: 'not_found',
    });
  });

  it('is valid or revoked when the signature matches, invalid when a stored field changed', async () => {
    await expect(answering({}).service.verify(code)).resolves.toMatchObject({ status: 'valid' });
    await expect(answering({ status: 'revoked' }).service.verify(code)).resolves.toMatchObject({
      status: 'revoked',
    });
    const altered = answering({ membershipId: newId() });
    await expect(altered.service.verify(code)).resolves.toEqual({ status: 'invalid' });
    expect(altered.log.warn).toHaveBeenCalledTimes(1);
  });
});

describe('platform approval', () => {
  it('needs the platform permission', async () => {
    const { service } = make({});
    await expect(service.platformApprove(ctx(), newId())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.platformPending(ctx(), {})).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each([
    ['not_found', 'certificate_not_found'],
    ['not_pending', 'certificate_not_pending'],
  ])('maps %s to %s', async (result, code) => {
    const { service } = make({ platformApprove: vi.fn(async () => ({ result })) });
    await expect(service.platformApprove(platformCtx(), newId())).rejects.toMatchObject({ code });
  });
});

describe('the revocation ledger', () => {
  const owed = (id: string) => ({ tenantId: TENANT, id, revokedAt: NOW.toISOString() });

  it('marks only what was written: a failed append stays owed', async () => {
    const [a, b] = [newId(), newId()];
    const revocationsLedgered = vi.fn();
    const append = vi.fn(async (e: { requestId: string }) => {
      if (e.requestId === a) throw new Error('bucket down');
    });
    const { service, log } = make(
      { revocationsUnledgered: vi.fn(async () => [owed(a), owed(b)]), revocationsLedgered },
      undefined,
      {},
      { append },
    );
    await expect(service.writeRevocationLedger()).resolves.toEqual({ written: 1 });
    expect(revocationsLedgered).toHaveBeenCalledWith(expect.anything(), [b], NOW);
    expect(append).toHaveBeenLastCalledWith({
      v: 1,
      requestId: b,
      tenantId: TENANT,
      level: 'certificate',
      at: NOW.toISOString(),
    });
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('re-applies revocations only, and counts each answer', async () => {
    const answers = ['reapplied', 'nothing'];
    const revocationReapply = vi.fn(async () => answers.shift());
    const entry = (level: string) => ({
      v: 1,
      requestId: newId(),
      tenantId: TENANT,
      level,
      at: NOW.toISOString(),
    });
    const { service } = make(
      { revocationReapply },
      undefined,
      {},
      {
        readAll: vi.fn(async () => [entry('college'), entry('certificate'), entry('certificate')]),
      },
    );
    await expect(service.reapplyRevocations()).resolves.toEqual({
      entries: 2,
      reapplied: 1,
      already: 0,
      nothing: 1,
    });
  });
});

describe('the PDF job', () => {
  const claim = {
    result: 'ok',
    college: 'C',
    holder: 'H',
    program: 'P',
    level: 'Gold',
    tz: 'Asia/Kolkata',
    issuedAt: NOW.toISOString(),
    percent: null,
    code: generateCertificateCode(),
  };
  const job = (attempt: number) => ({ attempt, maxAttempts: 5 });

  it('does nothing when there is nothing to claim', async () => {
    const put = vi.fn();
    const { service } = make({ pdfClaim: vi.fn(async () => ({ result: 'gone' })) }, undefined, {
      put,
    });
    await expect(service.buildPdf(TENANT, newId(), job(1))).resolves.toEqual({ built: 0 });
    expect(put).not.toHaveBeenCalled();
  });

  it('removes the object when the holder was erased while it was being made', async () => {
    const remove = vi.fn();
    const repo = {
      pdfClaim: vi.fn(async () => claim),
      pdfFinish: vi.fn(async () => ({ result: 'discard' })),
    };
    const { service } = make(repo, undefined, { put: vi.fn(), remove });
    await expect(service.buildPdf(TENANT, newId(), job(1))).resolves.toEqual({ built: 0 });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('rethrows a storage failure for a retry, and marks it failed only on the last attempt', async () => {
    const pdfFail = vi.fn();
    const { service } = make({ pdfClaim: vi.fn(async () => claim), pdfFail }, undefined, {
      put: vi.fn(async () => {
        throw new Error('storage down');
      }),
    });
    await expect(service.buildPdf(TENANT, newId(), job(1))).rejects.toThrow('storage down');
    expect(pdfFail).not.toHaveBeenCalled();
    await expect(service.buildPdf(TENANT, newId(), job(3))).rejects.toThrow('storage down');
    expect(pdfFail).toHaveBeenCalledTimes(1);
  });

  it('purges in batches: the objects first, then each key', async () => {
    const target = (id: string) => ({ tenantId: TENANT, id, key: `k${id}` });
    const batches = [[target('a'), target('b')], [target('c')]];
    const order: string[] = [];
    const repo = {
      purgeClaim: vi.fn(async () => batches.shift() ?? []),
      purgeDone: vi.fn(
        async (_c: unknown, _t: string, id: string) => void order.push(`done ${id}`),
      ),
    };
    const { service } = make(repo, undefined, {
      remove: vi.fn(async (keys: string[]) => void order.push(`remove ${keys.join(',')}`)),
    });
    await expect(service.purgePdfs()).resolves.toEqual({ purged: 3 });
    expect(order).toEqual(['remove ka,kb', 'done a', 'done b', 'remove kc', 'done c']);
  });
});
