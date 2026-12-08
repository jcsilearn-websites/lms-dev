import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../db/client';

// SQL only. Reads run in the college's transaction (row-level security); every write is a definer function on a plain connection.
export type Row = Record<string, unknown>;

const SELECT = sql`SELECT c.id, c.program_id, p.title AS program_title, c.batch_id, c.membership_id, mi.display_name AS holder_name,
       c.level, c.code, c.status, c.issued_at, c.platform_approved_at, c.revoked_at, c.revoke_reason, c.pdf_state, c.pdf_key
  FROM lms.certificates c
  JOIN lms.training_programs p ON p.tenant_id = c.tenant_id AND p.id = c.program_id
  JOIN lms.member_identity mi ON mi.tenant_id = c.tenant_id AND mi.membership_id = c.membership_id`;

export function createCertificatesRepository() {
  return {
    async list(
      tx: Executor,
      t: string,
      f: {
        status: string | null;
        programId: string | null;
        batchId: string | null;
        userId: string | null;
        limit: number;
        after: string | null;
      },
    ): Promise<Row[]> {
      const mine: SQL = f.userId ? sql`AND mi.user_id = ${f.userId}::uuid` : sql``;
      const r = await tx.execute(sql`${SELECT}
        WHERE c.tenant_id = ${t}::uuid ${mine}
          AND (${f.status}::text IS NULL OR c.status = ${f.status})
          AND (${f.programId}::uuid IS NULL OR c.program_id = ${f.programId}::uuid)
          AND (${f.batchId}::uuid IS NULL OR c.batch_id = ${f.batchId}::uuid)
          AND (${f.after}::uuid IS NULL OR c.id < ${f.after}::uuid)
        ORDER BY c.id DESC LIMIT ${f.limit + 1}`);
      return r.rows;
    },
    async get(tx: Executor, t: string, id: string, userId: string | null): Promise<Row | null> {
      const mine: SQL = userId ? sql`AND mi.user_id = ${userId}::uuid` : sql``;
      const r = await tx.execute(
        sql`${SELECT} WHERE c.tenant_id = ${t}::uuid AND c.id = ${id}::uuid ${mine}`,
      );
      return r.rows[0] ?? null;
    },
    async byRequestKey(tx: Executor, t: string, key: string): Promise<Row | null> {
      const r = await tx.execute(
        sql`${SELECT} WHERE c.tenant_id = ${t}::uuid AND c.request_key = ${key}::uuid`,
      );
      return r.rows[0] ?? null;
    },
    // ---- definer functions (autocommit connection)
    async issue(
      tx: Executor,
      a: {
        tenantId: string;
        programId: string;
        membershipId: string;
        actorId: string;
        requestKey: string;
        code: string;
        signature: string;
        evaluationId: string;
        now: Date;
      },
    ): Promise<Row> {
      const r =
        await tx.execute(sql`SELECT lms.certificate_issue(${a.tenantId}::uuid, ${a.programId}::uuid, ${a.membershipId}::uuid,
        ${a.actorId}::uuid, ${a.requestKey}::uuid, ${a.code}, ${a.signature}, ${a.evaluationId}::uuid, ${a.now.toISOString()}::timestamptz) AS r`);
      return r.rows[0]?.r as Row;
    },
    async revoke(
      tx: Executor,
      a: { tenantId: string; id: string; actorId: string; reason: string; now: Date },
    ): Promise<Row> {
      const r =
        await tx.execute(sql`SELECT lms.certificate_revoke(${a.tenantId}::uuid, ${a.id}::uuid, ${a.actorId}::uuid, ${a.reason},
        ${a.now.toISOString()}::timestamptz) AS r`);
      return r.rows[0]?.r as Row;
    },
    async revocationsUnledgered(tx: Executor, limit: number) {
      const r = await tx.execute(
        sql`SELECT r_tenant_id, r_id, r_revoked_at FROM lms.certificate_revocations_unledgered(${limit}::integer)`,
      );
      return r.rows.map((x) => ({
        tenantId: String(x.r_tenant_id),
        id: String(x.r_id),
        revokedAt: new Date(x.r_revoked_at as string | Date).toISOString(),
      }));
    },
    async revocationsLedgered(tx: Executor, ids: string[], now: Date): Promise<void> {
      await tx.execute(
        sql`SELECT lms.certificate_revocations_ledgered(${sql.param(ids)}::uuid[], ${now.toISOString()}::timestamptz)`,
      );
    },
    async revocationReapply(
      tx: Executor,
      a: { tenantId: string; id: string; revokedAt: string; now: Date },
    ): Promise<'reapplied' | 'already' | 'nothing'> {
      const r = await tx.execute(
        sql`SELECT lms.certificate_revocation_reapply(${a.tenantId}::uuid, ${a.id}::uuid, ${a.revokedAt}::timestamptz,
        ${a.now.toISOString()}::timestamptz) AS r`,
      );
      return r.rows[0]?.r as 'reapplied' | 'already' | 'nothing';
    },
    async pdfRequest(
      tx: Executor,
      a: { tenantId: string; id: string; actorId: string },
    ): Promise<Row> {
      const r = await tx.execute(
        sql`SELECT lms.certificate_pdf_request(${a.tenantId}::uuid, ${a.id}::uuid, ${a.actorId}::uuid) AS r`,
      );
      return r.rows[0]?.r as Row;
    },
    async verify(tx: Executor, code: string): Promise<Row | null> {
      const r = await tx.execute(sql`SELECT lms.certificate_verify(${code}) AS r`);
      return (r.rows[0]?.r as Row | null) ?? null;
    },
    async pdfClaim(tx: Executor, tenantId: string, id: string, now: Date): Promise<Row> {
      const r = await tx.execute(
        sql`SELECT lms.certificate_pdf_claim(${tenantId}::uuid, ${id}::uuid, ${now.toISOString()}::timestamptz) AS r`,
      );
      return r.rows[0]?.r as Row;
    },
    async pdfFinish(
      tx: Executor,
      a: { tenantId: string; id: string; key: string; size: number; sha256: string; now: Date },
    ): Promise<Row> {
      const r =
        await tx.execute(sql`SELECT lms.certificate_pdf_finish(${a.tenantId}::uuid, ${a.id}::uuid, ${a.key}, ${a.size}::bigint,
        ${a.sha256}, ${a.now.toISOString()}::timestamptz) AS r`);
      return r.rows[0]?.r as Row;
    },
    async pdfFail(tx: Executor, tenantId: string, id: string): Promise<void> {
      await tx.execute(sql`SELECT lms.certificate_pdf_fail(${tenantId}::uuid, ${id}::uuid)`);
    },
    async purgeClaim(tx: Executor, now: Date, limit: number) {
      const r = await tx.execute(
        sql`SELECT r_tenant_id, r_id, r_key FROM lms.certificate_pdf_purge_claim(${now.toISOString()}::timestamptz, ${limit}::integer)`,
      );
      return r.rows.map((x) => ({
        tenantId: String(x.r_tenant_id),
        id: String(x.r_id),
        key: String(x.r_key),
      }));
    },
    async purgeDone(tx: Executor, tenantId: string, id: string, key: string): Promise<void> {
      await tx.execute(
        sql`SELECT lms.certificate_pdf_purge_done(${tenantId}::uuid, ${id}::uuid, ${key})`,
      );
    },
    // ---- platform
    async platformPending(tx: Executor, actorId: string, limit: number, after: string | null) {
      const r = await tx.execute(
        sql`SELECT * FROM lms.platform_certificates_pending(${actorId}::uuid, ${limit + 1}::integer, ${after}::uuid)`,
      );
      return r.rows;
    },
    async platformApprove(
      tx: Executor,
      a: { actorId: string; id: string; auditId: string; ip: string | null; now: Date },
    ): Promise<Row> {
      const r =
        await tx.execute(sql`SELECT lms.platform_certificate_approve(${a.actorId}::uuid, ${a.id}::uuid, ${a.auditId}::uuid,
        ${a.ip}::inet, ${a.now.toISOString()}::timestamptz) AS r`);
      return r.rows[0]?.r as Row;
    },
  };
}
export type CertificatesRepository = ReturnType<typeof createCertificatesRepository>;
