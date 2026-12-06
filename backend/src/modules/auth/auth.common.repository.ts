import { sql } from 'drizzle-orm';
import type { RecoveryHash } from '../../core/mfa-crypto';
import { pgArray } from '../../core/pg-array';
import type { Executor } from '../../db/client';
import type { SessionInput, SignedIn } from './auth.mfa.repository';

// SQL only (common sign-in, docs/adr/0027-common-login.md). Tickets and handoff codes are NOT readable by lms_app: every function here
// calls a SECURITY DEFINER function (migration 0074) on a no-tenant executor. One call = one statement = one round trip. Every time
// decision takes `now` from the caller.

export interface CommonLoginBegin {
  userId: string | null;
  passwordHash: string | null;
  lockedUntil: Date | null;
  isPlatformAdmin: boolean;
  mfaEnrolled: boolean;
  /** the college where this person is an administrator (where an enrolment link is sent), or null */
  adminTenant: string | null;
}

export interface CommonCollegeRow {
  id: string;
  slug: string;
  name: string;
  branding: unknown;
}

export function createCommonLoginRepository() {
  return {
    async loginBegin(db: Executor, email: string): Promise<CommonLoginBegin> {
      const res = await db.execute(sql`select * from lms.common_login_begin(${email}::text)`);
      const r = res.rows[0] as {
        r_user_id: string | null;
        r_password_hash: string | null;
        r_locked_until: Date | string | null;
        r_is_platform_admin: boolean | null;
        r_mfa_enrolled: boolean | null;
        r_admin_tenant: string | null;
      };
      return {
        userId: r.r_user_id,
        passwordHash: r.r_password_hash,
        lockedUntil: r.r_locked_until === null ? null : new Date(r.r_locked_until),
        isPlatformAdmin: r.r_is_platform_admin === true,
        mfaEnrolled: r.r_mfa_enrolled === true,
        adminTenant: r.r_admin_tenant,
      };
    },

    /** No second step needed: the ticket. false = refused (an enrolled person, an administrator under enforcement, a locked account). */
    async ticketDirect(
      db: Executor,
      a: {
        id: string;
        tokenHash: Buffer;
        userId: string;
        ttlSeconds: number;
        ip: string | null;
        auditId: string;
        requireMfa: boolean;
        now: Date;
      },
    ): Promise<boolean> {
      const res = await db.execute(
        sql`select lms.common_ticket_direct(${a.id}::uuid, ${a.tokenHash}::bytea, ${a.userId}::uuid, ${a.ttlSeconds}::int, ${a.ip}::inet, ${a.auditId}::uuid, ${a.requireMfa}::boolean, ${a.now.toISOString()}::timestamptz) as ok`,
      );
      return (res.rows[0] as { ok: boolean }).ok;
    },

    async challengeCreate(
      db: Executor,
      a: {
        id: string;
        tokenHash: Buffer;
        userId: string;
        ttlSeconds: number;
        ip: string | null;
        userAgent: string | null;
        auditId: string;
        now: Date;
      },
    ): Promise<boolean> {
      const res = await db.execute(
        sql`select lms.common_challenge_create(${a.id}::uuid, ${a.tokenHash}::bytea, ${a.userId}::uuid, ${a.ttlSeconds}::int, ${a.ip}::inet, ${a.userAgent}::text, ${a.auditId}::uuid, ${a.now.toISOString()}::timestamptz) as ok`,
      );
      return (res.rows[0] as { ok: boolean }).ok;
    },

    async enrolLinkRequested(
      db: Executor,
      a: { userId: string; key: string; auditId: string; ip: string | null },
    ): Promise<boolean> {
      const res = await db.execute(
        sql`select lms.common_enrol_link_requested(${a.userId}::uuid, ${a.key}::text, ${a.auditId}::uuid, ${a.ip}::inet) as ok`,
      );
      return (res.rows[0] as { ok: boolean }).ok;
    },

    async totpAttempt(
      db: Executor,
      a: {
        challengeHash: Buffer;
        maxPerChallenge: number;
        ip: string | null;
        auditId: string;
        lockAuditId: string;
        now: Date;
      },
    ): Promise<
      | { status: 'ok'; userId: string; sealed: { kid: string; nonce: Buffer; ciphertext: Buffer } }
      | { status: 'invalid' }
      | { status: 'locked'; retryAfterSeconds: number }
    > {
      const res = await db.execute(
        sql`select * from lms.common_totp_attempt(${a.challengeHash}::bytea, ${a.maxPerChallenge}::int, ${a.ip}::inet, ${a.auditId}::uuid, ${a.lockAuditId}::uuid, ${a.now.toISOString()}::timestamptz)`,
      );
      const r = res.rows[0] as {
        r_status: 'ok' | 'invalid' | 'locked';
        r_user_id: string;
        r_ciphertext: Buffer;
        r_nonce: Buffer;
        r_key_id: string;
        r_retry_after: number;
      };
      if (r.r_status === 'ok') {
        return {
          status: 'ok',
          userId: r.r_user_id,
          sealed: { kid: r.r_key_id, nonce: r.r_nonce, ciphertext: r.r_ciphertext },
        };
      }
      if (r.r_status === 'locked') return { status: 'locked', retryAfterSeconds: r.r_retry_after };
      return { status: 'invalid' };
    },

    async totpAccept(
      db: Executor,
      a: {
        challengeHash: Buffer;
        step: number;
        ticketId: string;
        ticketHash: Buffer;
        ticketTtlSeconds: number;
        ip: string | null;
        auditId: string;
        now: Date;
      },
    ): Promise<'ok' | 'replayed' | 'invalid'> {
      const res = await db.execute(
        sql`select * from lms.common_totp_accept(${a.challengeHash}::bytea, ${a.step}::bigint, ${a.ticketId}::uuid, ${a.ticketHash}::bytea, ${a.ticketTtlSeconds}::int, ${a.ip}::inet, ${a.auditId}::uuid, ${a.now.toISOString()}::timestamptz)`,
      );
      const r = res.rows[0] as { r_status: 'ok' | 'replayed' | 'invalid' };
      return r.r_status;
    },

    async recoveryUse(
      db: Executor,
      a: {
        challengeHash: Buffer;
        candidates: RecoveryHash[];
        maxPerChallenge: number;
        ticketId: string;
        ticketHash: Buffer;
        ticketTtlSeconds: number;
        ip: string | null;
        auditId: string;
        loginAuditId: string;
        now: Date;
      },
    ): Promise<
      { status: 'ok' | 'invalid' | 'wrong' } | { status: 'locked'; retryAfterSeconds: number }
    > {
      const hashes = pgArray(a.candidates.map((c) => `\\x${c.hash.toString('hex')}`));
      const kids = pgArray(a.candidates.map((c) => c.kid));
      const res = await db.execute(
        sql`select * from lms.common_recovery_use(${a.challengeHash}::bytea, ${hashes}::bytea[], ${kids}::text[], ${a.maxPerChallenge}::int, ${a.ticketId}::uuid, ${a.ticketHash}::bytea, ${a.ticketTtlSeconds}::int, ${a.ip}::inet, ${a.auditId}::uuid, ${a.loginAuditId}::uuid, ${a.now.toISOString()}::timestamptz)`,
      );
      const r = res.rows[0] as {
        r_status: 'ok' | 'invalid' | 'wrong' | 'locked';
        r_retry_after: number;
      };
      if (r.r_status === 'locked') {
        return { status: 'locked', retryAfterSeconds: r.r_retry_after };
      }
      return { status: r.r_status };
    },

    /** null = the ticket is not live; otherwise the colleges the person may enter (possibly none). */
    async colleges(
      db: Executor,
      ticketHash: Buffer,
      now: Date,
    ): Promise<CommonCollegeRow[] | null> {
      const res = await db.execute(
        sql`select * from lms.common_colleges(${ticketHash}::bytea, ${now.toISOString()}::timestamptz)`,
      );
      const rows = res.rows as {
        r_tenant_id: string | null;
        r_slug: string | null;
        r_name: string | null;
        r_branding: unknown;
      }[];
      if (rows.length === 0) return null;
      return rows.flatMap((r) =>
        r.r_tenant_id && r.r_slug
          ? [
              {
                id: r.r_tenant_id,
                slug: r.r_slug,
                name: r.r_name ?? r.r_slug,
                branding: r.r_branding,
              },
            ]
          : [],
      );
    },

    async choose(
      db: Executor,
      a: {
        ticketHash: Buffer;
        tenantId: string;
        codeId: string;
        codeHash: Buffer;
        nonceHash: Buffer;
        ttlSeconds: number;
        ip: string | null;
        auditId: string;
        requireMfa: boolean;
        now: Date;
      },
    ): Promise<{ status: 'ok'; slug: string } | { status: 'invalid' | 'denied' }> {
      const res = await db.execute(
        sql`select * from lms.common_choose(${a.ticketHash}::bytea, ${a.tenantId}::uuid, ${a.codeId}::uuid, ${a.codeHash}::bytea, ${a.nonceHash}::bytea, ${a.ttlSeconds}::int, ${a.ip}::inet, ${a.auditId}::uuid, ${a.requireMfa}::boolean, ${a.now.toISOString()}::timestamptz)`,
      );
      const r = res.rows[0] as { r_status: 'ok' | 'invalid' | 'denied'; r_slug: string | null };
      return r.r_status === 'ok' && r.r_slug
        ? { status: 'ok', slug: r.r_slug }
        : { status: r.r_status === 'denied' ? 'denied' : 'invalid' };
    },

    async exchange(
      db: Executor,
      a: SessionInput & {
        codeHash: Buffer;
        nonceHash: Buffer;
        tenantId: string;
        auditId: string;
        loginAuditId: string;
        requireMfa: boolean;
        now: Date;
      },
    ): Promise<SignedIn | null> {
      const res = await db.execute(
        sql`select * from lms.auth_handoff_exchange(${a.codeHash}::bytea, ${a.nonceHash}::bytea, ${a.tenantId}::uuid, ${a.sessionId}::uuid, ${a.tokenHash}::bytea, ${a.idleSeconds}::int, ${a.absoluteSeconds}::int, ${a.ip}::inet, ${a.userAgent}::text, ${a.auditId}::uuid, ${a.loginAuditId}::uuid, ${a.requireMfa}::boolean, ${a.now.toISOString()}::timestamptz)`,
      );
      const r = res.rows[0] as {
        r_status: string;
        r_user_id: string;
        r_email: string;
        r_display_name: string;
        r_role: SignedIn['role'];
        r_is_platform_admin: boolean;
        r_expires_at: Date | string;
      };
      if (r.r_status !== 'ok') return null;
      return {
        userId: r.r_user_id,
        email: r.r_email,
        displayName: r.r_display_name,
        role: r.r_role,
        isPlatformAdmin: r.r_is_platform_admin,
        expiresAt: new Date(r.r_expires_at),
      };
    },
  };
}
export type CommonLoginRepository = ReturnType<typeof createCommonLoginRepository>;
