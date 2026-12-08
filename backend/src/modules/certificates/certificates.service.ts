import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import type { CertificateDto } from '../../contracts';
import { can } from '../../core/authz';
import {
  formatCertificateCode,
  generateCertificateCode,
  parseCertificateCode,
} from '../../core/certificate-code';
import { type CertificateFacts, renderCertificatePdf } from '../../core/certificate-pdf';
import type { RequestContext } from '../../core/context';
import type { ErasureLedger } from '../../core/erasure-ledger';
import { ForbiddenError, NotFoundError } from '../../core/errors';
import type { JobContext } from '../../core/handlers';
import { type KeyRing, open, seal } from '../../core/keyring';
import { buildPage, normalizePage } from '../../core/pagination';
import type { StorageProvider } from '../../core/storage';
import { storageKey } from '../../core/storage';
import { newId } from '../../core/uuid';
import type { Database } from '../../db/client';
import type { AuditService } from '../audit';
import type { ProgramsService } from '../programs';
import {
  CertificateBusyError,
  CertificateLearnerNotActiveError,
  CertificateLearnerNotEnrolledError,
  CertificateNotFoundError,
  CertificateNotIssuedError,
  CertificateRequestKeyReusedError,
  CertificateRevokedError,
  NotEligibleError,
  PdfNotReadyError,
} from './certificates.errors';
import type { CertificatesRepository, Row } from './certificates.repository';

const PURPOSE = 'certificate';
const PDF_MAX_BYTES = 1_000_000;
const PDF_ATTEMPTS = 3;
const STALE_RETRIES = 3;

/** The text the signature covers. The holder's NAME is not in it (an erasure replaces the name; the record and its signature stay valid). */
export function signedPayload(c: {
  code: string;
  tenantId: string;
  programId: string;
  membershipId: string;
  evaluationId: string;
  issuedAt: Date;
}): string {
  return Buffer.from(
    JSON.stringify({
      v: 1,
      c: c.code,
      t: c.tenantId,
      p: c.programId,
      m: c.membershipId,
      e: c.evaluationId,
      i: c.issuedAt.toISOString(),
    }),
  ).toString('base64url');
}

export function createCertificatesService(deps: {
  db: Pick<Database, 'withTenant' | 'withoutTenant'>;
  certificatesRepo: CertificatesRepository;
  auditService: Pick<AuditService, 'recordIn'>;
  programsService: Pick<ProgramsService, 'evaluate'>;
  storage: StorageProvider;
  ring: KeyRing;
  /** outside the database: revocations are written here so that a restore cannot undo them */
  ledger: ErasureLedger;
  config: { verifyOrigin: string; purgeBatch?: number };
  clock?: () => Date;
  log?: { warn: (o: object, m: string) => void };
}) {
  const { db, certificatesRepo: repo, auditService: audit, programsService, storage, ring } = deps;
  const clock = deps.clock ?? (() => new Date());
  const purgeBatch = deps.config.purgeBatch ?? 100;
  const verifyUrl = (code: string) => `${deps.config.verifyOrigin}/verify/${code}`;

  const need = (
    ctx: RequestContext,
    p: 'certificate.read' | 'certificate.approve' | 'certificate.revoke',
  ): string => {
    if (!ctx.tenantId || !can(ctx, p)) throw new ForbiddenError();
    return ctx.tenantId;
  };

  const toDto = (x: Row, admin: boolean): CertificateDto => ({
    id: String(x.id),
    programId: String(x.program_id),
    programTitle: String(x.program_title),
    batchId: String(x.batch_id),
    membershipId: String(x.membership_id),
    holderName: String(x.holder_name),
    level: String(x.level),
    code: formatCertificateCode(String(x.code)),
    status: x.status as CertificateDto['status'],
    issuedAt: new Date(x.issued_at as string | Date).toISOString(),
    platformApprovedAt: x.platform_approved_at
      ? new Date(x.platform_approved_at as string | Date).toISOString()
      : null,
    revokedAt: x.revoked_at ? new Date(x.revoked_at as string | Date).toISOString() : null,
    revokeReason: admin ? ((x.revoke_reason as string | null) ?? null) : null,
    pdfState: x.pdf_state as CertificateDto['pdfState'],
    verifyUrl: verifyUrl(String(x.code)),
  });

  function failure(r: Row): never {
    switch (r.result) {
      case 'forbidden':
        throw new ForbiddenError();
      case 'request_key_reused':
        throw new CertificateRequestKeyReusedError();
      case 'learner_not_active':
      case 'not_active':
        throw new CertificateLearnerNotActiveError();
      case 'not_enrolled':
        throw new CertificateLearnerNotEnrolledError();
      case 'not_found':
      case 'program_not_found':
        throw new CertificateNotFoundError();
      case 'not_eligible':
        throw new NotEligibleError(
          (r.rules as { rule: string; passed: boolean; reason: string }[])
            .filter((x) => !x.passed)
            .map((x) => ({ path: x.rule, message: x.reason })),
        );
      case 'not_issued':
        throw new CertificateNotIssuedError();
      case 'erased':
        throw new PdfNotReadyError(true);
      default:
        throw new Error(`unexpected certificate result ${String(r.result)}`);
    }
  }

  return {
    /**
     * Approves and issues. The learner is evaluated first (the snapshot id is bound into the signature); the database evaluates again under the
     * person's lock and refuses when the snapshot is not the same one ('stale': the data changed meanwhile, the service signs again, at most
     * three times). One request key = one certificate; a second certificate for the same person and program cannot exist while the first is live.
     */
    async approve(
      ctx: RequestContext,
      programId: string,
      membershipId: string,
      requestKey: string,
    ) {
      const t = need(ctx, 'certificate.approve');
      const existing = await db.withTenant(t, (tx) => repo.byRequestKey(tx, t, requestKey));
      if (existing) {
        if (existing.program_id !== programId || existing.membership_id !== membershipId)
          throw new CertificateRequestKeyReusedError();
        return { certificate: toDto(existing, true), created: false };
      }
      for (let attempt = 0; attempt < STALE_RETRIES; attempt++) {
        const ev = await programsService.evaluate(ctx, programId, membershipId, clock());
        if (!ev.eligible)
          throw new NotEligibleError(
            (ev.rules as unknown as { rule: string; passed: boolean; reason: string }[])
              .filter((x) => !x.passed)
              .map((x) => ({ path: x.rule, message: x.reason })),
          );
        const now = clock();
        const code = generateCertificateCode();
        const signature = seal(
          ring,
          PURPOSE,
          signedPayload({
            code,
            tenantId: t,
            programId,
            membershipId,
            evaluationId: ev.evaluationId,
            issuedAt: now,
          }),
        );
        const r = await db.withoutTenant((c) =>
          repo.issue(c, {
            tenantId: t,
            programId,
            membershipId,
            actorId: ctx.userId,
            requestKey,
            code,
            signature,
            evaluationId: ev.evaluationId,
            now,
          }),
        );
        if (r.result === 'stale') continue;
        if (r.result !== 'ok') failure(r);
        const row = await db.withTenant(t, (tx) => repo.get(tx, t, String(r.id), null));
        if (!row) throw new CertificateNotFoundError();
        return { certificate: toDto(row, true), created: r.replay !== true && r.already !== true };
      }
      throw new CertificateBusyError();
    },

    async list(
      ctx: RequestContext,
      q: {
        status?: string | undefined;
        programId?: string | undefined;
        batchId?: string | undefined;
        limit?: number | undefined;
        after?: string | undefined;
      },
    ) {
      const t = need(ctx, 'certificate.read');
      return page(t, null, q, true);
    },
    async listMine(
      ctx: RequestContext,
      q: { limit?: number | undefined; after?: string | undefined },
    ) {
      if (!ctx.tenantId) throw new ForbiddenError();
      return page(ctx.tenantId, ctx.userId, q, false);
    },
    async get(ctx: RequestContext, id: string) {
      const t = need(ctx, 'certificate.read');
      const row = await db.withTenant(t, (tx) => repo.get(tx, t, id, null));
      if (!row) throw new CertificateNotFoundError();
      return toDto(row, true);
    },

    async revoke(ctx: RequestContext, id: string, reason: string) {
      const t = need(ctx, 'certificate.revoke');
      const r = await db.withoutTenant((c) =>
        repo.revoke(c, {
          tenantId: t,
          id,
          actorId: ctx.userId,
          reason: reason.trim(),
          now: clock(),
        }),
      );
      if (r.result !== 'ok') failure(r);
      const row = await db.withTenant(t, (tx) => repo.get(tx, t, id, null));
      if (!row) throw new CertificateNotFoundError();
      return toDto(row, true);
    },

    /** Makes the PDF again (a job); an issued certificate whose holder is not erased. */
    async requestPdf(ctx: RequestContext, id: string) {
      const t = need(ctx, 'certificate.approve');
      const r = await db.withoutTenant((c) =>
        repo.pdfRequest(c, { tenantId: t, id, actorId: ctx.userId }),
      );
      if (r.result !== 'ok') failure(r);
      return { queued: true };
    },

    /** A short-lived signed link to the PDF; audited in the same transaction as the read. `mine` = the owner's route. */
    async downloadLink(ctx: RequestContext, id: string, mine: boolean) {
      const t = mine ? ctx.tenantId : need(ctx, 'certificate.read');
      if (!t) throw new ForbiddenError();
      const row = await db.withTenant(t, async (tx) => {
        const x = await repo.get(tx, t, id, mine ? ctx.userId : null);
        if (!x) throw new CertificateNotFoundError();
        if (x.status === 'revoked') throw new CertificateRevokedError();
        if (x.status !== 'issued') throw new CertificateNotIssuedError();
        if (x.pdf_state !== 'ready' || !x.pdf_key)
          throw new PdfNotReadyError(x.pdf_state === 'purged');
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'certificate.downloaded',
          targetType: 'certificate',
          targetId: id,
          metadata: { by: mine ? 'owner' : 'administrator' },
        });
        return x;
      });
      const fileName = `certificate-${formatCertificateCode(String(row.code))}.pdf`;
      const target = await storage.createDownloadTarget({
        key: String(row.pdf_key),
        fileName,
        contentType: 'application/pdf',
        inline: false,
      });
      return { url: target.url, expiresAt: target.expiresAt.toISOString(), fileName };
    },

    // ------------------------------------------------------------------ public verification
    /**
     * Anyone with the number may check ONE certificate. A malformed number (wrong length, a typo caught by the check character) and an unknown
     * one give the SAME answer; a certificate waiting for its second approval is "not found" too (it is not valid yet). The signature is
     * verified here against the keys of the ring and against the stored fields: a stored row that was altered answers "invalid".
     */
    async verify(input: string) {
      const code = parseCertificateCode(input);
      if (!code) return { status: 'not_found' as const };
      const r = await db.withoutTenant((c) => repo.verify(c, code));
      if (!r || r.status === 'pending_platform') return { status: 'not_found' as const };
      const issuedAt = new Date(r.issuedAt as string);
      const opened = open(ring, PURPOSE, String(r.signature), { mac: () => '' });
      const expected = signedPayload({
        code,
        tenantId: String(r.tenantId),
        programId: String(r.programId),
        membershipId: String(r.membershipId),
        evaluationId: String(r.evaluationId),
        issuedAt,
      });
      if (!opened || opened.payload !== expected) {
        deps.log?.warn(
          { event: 'certificate_signature_invalid' },
          'certificate signature did not verify',
        );
        return { status: 'invalid' as const };
      }
      return {
        status: r.status === 'revoked' ? ('revoked' as const) : ('valid' as const),
        holder: String(r.holder),
        program: String(r.program),
        level: String(r.level),
        college: String(r.college),
        issuedAt: issuedAt.toISOString(),
        ...(r.revokedAt ? { revokedAt: new Date(r.revokedAt as string).toISOString() } : {}),
        ...(r.percent !== null && r.percent !== undefined ? { percent: Number(r.percent) } : {}),
      };
    },

    // ------------------------------------------------------------------ platform (second approval)
    async platformPending(
      ctx: RequestContext,
      q: { limit?: number | undefined; after?: string | undefined },
    ) {
      if (!can(ctx, 'platform.certificate.approve')) throw new ForbiddenError();
      const p = normalizePage({ limit: q.limit, after: q.after });
      const rows = await db.withoutTenant((c) =>
        repo.platformPending(c, ctx.userId, p.limit, p.after ?? null),
      );
      const built = buildPage(
        rows.map((x) => ({
          id: String(x.r_id),
          tenantSlug: String(x.r_tenant_slug),
          programTitle: String(x.r_program_title),
          level: String(x.r_level),
          code: formatCertificateCode(String(x.r_code)),
          issuedAt: new Date(x.r_issued_at as string | Date).toISOString(),
          holderName: String(x.r_holder),
        })),
        p.limit,
      );
      return built;
    },
    async platformApprove(ctx: RequestContext, id: string) {
      if (!can(ctx, 'platform.certificate.approve')) throw new ForbiddenError();
      const r = await db.withoutTenant((c) =>
        repo.platformApprove(c, {
          actorId: ctx.userId,
          id,
          auditId: newId(),
          ip: ctx.ip,
          now: clock(),
        }),
      );
      if (r.result === 'not_found') throw new CertificateNotFoundError();
      if (r.result === 'not_pending')
        throw new NotFoundError(
          'certificate_not_pending',
          'This certificate is not waiting for approval',
        );
      return { id: String(r.id), status: 'issued' as const };
    },

    // ------------------------------------------------------------------ the worker
    /** Makes and stores the PDF of one certificate. Deterministic bytes; a retry replaces the object under the same key. */
    async buildPdf(
      tenantId: string,
      id: string,
      job: Pick<JobContext, 'attempt' | 'maxAttempts'>,
    ): Promise<{ built: number }> {
      const claim = await db.withoutTenant((c) => repo.pdfClaim(c, tenantId, id, clock()));
      if (claim.result !== 'ok') return { built: 0 };
      try {
        const facts: CertificateFacts = {
          college: String(claim.college),
          holder: String(claim.holder),
          program: String(claim.program),
          level: String(claim.level),
          issuedOn: new Intl.DateTimeFormat('en-GB', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: String(claim.tz),
          }).format(new Date(claim.issuedAt as string)),
          percent:
            claim.percent === null || claim.percent === undefined ? null : Number(claim.percent),
          code: formatCertificateCode(String(claim.code)),
          verifyUrl: verifyUrl(String(claim.code)),
        };
        const bytes = renderCertificatePdf(facts);
        const key = storageKey(tenantId, id);
        await storage.put(key, Readable.from([bytes]), PDF_MAX_BYTES);
        const fin = await db.withoutTenant((c) =>
          repo.pdfFinish(c, {
            tenantId,
            id,
            key,
            size: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
            now: clock(),
          }),
        );
        // the person was erased (or the certificate revoked) while the file was being made: it goes at once, the purge clears the key
        if (fin.result === 'discard') await storage.remove([key]);
        return { built: fin.result === 'ok' ? 1 : 0 };
      } catch (err) {
        if (job.attempt >= Math.min(job.maxAttempts, PDF_ATTEMPTS))
          await db.withoutTenant((c) => repo.pdfFail(c, tenantId, id));
        throw err;
      }
    },

    /**
     * Writes the revocations the ledger does not have yet (ids and the instant), then records that it was done. An entry that could not be
     * written stays owed and the next run writes it: never lost, never "done" without being written.
     */
    async writeRevocationLedger(): Promise<{ written: number }> {
      const pending = await db.withoutTenant((c) => repo.revocationsUnledgered(c, 200));
      const done: string[] = [];
      for (const p of pending) {
        try {
          await deps.ledger.append({
            v: 1,
            requestId: p.id,
            tenantId: p.tenantId,
            level: 'certificate',
            at: p.revokedAt,
          });
          done.push(p.id);
        } catch {
          deps.log?.warn({ event: 'certificate_ledger_failed' }, 'a revocation is still owed');
        }
      }
      if (done.length > 0)
        await db.withoutTenant((c) => repo.revocationsLedgered(c, done, clock()));
      return { written: done.length };
    },

    /** After a restore of an older backup: every revocation in the ledger is applied again. Idempotent. */
    async reapplyRevocations() {
      const out = { entries: 0, reapplied: 0, already: 0, nothing: 0 };
      for (const e of await deps.ledger.readAll()) {
        if (e.level !== 'certificate') continue;
        out.entries += 1;
        const result = await db.withoutTenant((c) =>
          repo.revocationReapply(c, {
            tenantId: e.tenantId,
            id: e.requestId,
            revokedAt: e.at,
            now: clock(),
          }),
        );
        out[result] += 1;
      }
      return out;
    },

    /** Deletes the objects of erased holders and revoked certificates, then clears the keys (the row stays). */
    async purgePdfs(opts: { now?: Date; signal?: AbortSignal } = {}): Promise<{ purged: number }> {
      let purged = 0;
      for (let i = 0; i < 100 && !opts.signal?.aborted; i++) {
        const rows = await db.withoutTenant((c) =>
          repo.purgeClaim(c, opts.now ?? clock(), purgeBatch),
        );
        if (rows.length === 0) break;
        await storage.remove(rows.map((r) => r.key));
        for (const r of rows)
          await db.withoutTenant((c) => repo.purgeDone(c, r.tenantId, r.id, r.key));
        purged += rows.length;
        if (rows.length < purgeBatch) break;
      }
      return { purged };
    },
  };

  async function page(
    t: string,
    userId: string | null,
    q: {
      status?: string | undefined;
      programId?: string | undefined;
      batchId?: string | undefined;
      limit?: number | undefined;
      after?: string | undefined;
    },
    admin: boolean,
  ) {
    const p = normalizePage({ limit: q.limit, after: q.after });
    const rows = await db.withTenant(t, (tx) =>
      repo.list(tx, t, {
        status: q.status ?? null,
        programId: q.programId ?? null,
        batchId: q.batchId ?? null,
        userId,
        limit: p.limit,
        after: p.after ?? null,
      }),
    );
    const built = buildPage(
      rows.map((x) => ({ ...toDto(x, admin), id: String(x.id) })),
      p.limit,
    );
    return built;
  }
}
export type CertificatesService = ReturnType<typeof createCertificatesService>;
