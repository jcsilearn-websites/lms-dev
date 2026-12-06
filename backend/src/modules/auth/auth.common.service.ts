import { type CommonCollege, HEX_COLOR_PATTERN } from '../../contracts';
import type { ClientInfo } from '../../core/context';
import { NotFoundError } from '../../core/errors';
import { type MfaCrypto, MfaKeyError, normalizeRecoveryCode } from '../../core/mfa-crypto';
import { generateToken, hashToken } from '../../core/tokens';
import { matchTotpStep } from '../../core/totp';
import { newId } from '../../core/uuid';
import type { Database } from '../../db/client';
import type { CommonLoginRepository } from './auth.common.repository';
import {
  HandoffInvalidError,
  MfaChallengeInvalidError,
  MfaCodeInvalidError,
  MfaCodeRequiredError,
  MfaLockedError,
} from './auth.errors';
import { MFA_CHALLENGE_TTL_SECONDS, MFA_TRIES_PER_CHALLENGE } from './auth.mfa.service';

// COMMON SIGN-IN (docs/adr/0027-common-login.md). The database decides every state change (lockout, replay, single use, audit); this
// service only does what needs the key (open the secret, hash a recovery code) or randomness. No session is created on the common host:
// the last step issues a TICKET, choosing a college turns it into a one-time HANDOFF CODE, the college host exchanges the code.

/** the ticket (the cookie of the common host after authentication) lives this long */
export const COMMON_TICKET_TTL_SECONDS = 10 * 60;
/** the handoff code lives this long: it only has to survive one redirect */
export const HANDOFF_CODE_TTL_SECONDS = 60;
const DEFAULT_COLOR = '#2563eb';
const HEX = new RegExp(HEX_COLOR_PATTERN);

export interface CommonLoginConfig {
  /** administrators are FORCED to enrol (MFA_ENFORCEMENT) */
  enforced: boolean;
  sessionIdleSeconds: number;
  sessionAbsoluteSeconds: number;
}

/** The branding setting is jsonb: never trust its shape. */
function collegeOf(r: {
  id: string;
  slug: string;
  name: string;
  branding: unknown;
}): CommonCollege {
  const v = (r.branding && typeof r.branding === 'object' ? r.branding : {}) as Record<
    string,
    unknown
  >;
  return {
    id: r.id,
    slug: r.slug,
    displayName:
      typeof v.displayName === 'string' && v.displayName.trim() ? v.displayName.trim() : r.name,
    primaryColor:
      typeof v.primaryColor === 'string' && HEX.test(v.primaryColor)
        ? v.primaryColor.toLowerCase()
        : DEFAULT_COLOR,
  };
}

export interface CommonTicket {
  /** the raw cookie value (only its SHA-256 is stored) */
  token: string;
}

export function createCommonLoginService(deps: {
  db: Pick<Database, 'withoutTenant'>;
  commonRepo: CommonLoginRepository;
  /** null in a process that was given no key (it can then not verify a code) */
  crypto: MfaCrypto | null;
  config: CommonLoginConfig;
  /** every time decision uses this clock (tests pass explicit instants) */
  now?: () => Date;
}) {
  const { db, commonRepo, config } = deps;
  const now = deps.now ?? (() => new Date());
  const keys = (): MfaCrypto => {
    if (!deps.crypto)
      throw new MfaKeyError('MFA_ENCRYPTION_KEYS is not configured in this process');
    return deps.crypto;
  };

  async function newTicket() {
    const token = await generateToken();
    return { token, id: newId(), hash: hashToken(token) };
  }

  return {
    /**
     * The password was right (checked by AuthService.loginCommon, with the same lockout and timing as every sign-in).
     * Enrolled: a challenge. Must enrol (an administrator, enforcement on): the enrolment link of their college. Otherwise: the ticket.
     * null = the account may not sign in here after all (the caller answers like a wrong password).
     */
    async afterPassword(input: {
      userId: string;
      enrolled: boolean;
      mustEnrol: boolean;
      client: ClientInfo;
    }): Promise<
      | { step: 'totp'; challengeToken: string }
      | { step: 'enrol_email' }
      | { step: 'ticket'; ticketToken: string }
      | null
    > {
      if (input.enrolled) {
        const challengeToken = await generateToken();
        const created = await db.withoutTenant((exec) =>
          commonRepo.challengeCreate(exec, {
            id: newId(),
            tokenHash: hashToken(challengeToken),
            userId: input.userId,
            ttlSeconds: MFA_CHALLENGE_TTL_SECONDS,
            ip: input.client.ip,
            userAgent: input.client.userAgent,
            auditId: newId(),
            now: now(),
          }),
        );
        return created ? { step: 'totp', challengeToken } : null;
      }
      if (input.mustEnrol) {
        const queued = await db.withoutTenant((exec) =>
          commonRepo.enrolLinkRequested(exec, {
            userId: input.userId,
            key: `mfa-enrol:${newId()}`,
            auditId: newId(),
            ip: input.client.ip,
          }),
        );
        return queued ? { step: 'enrol_email' } : null;
      }
      const ticket = await newTicket();
      const ok = await db.withoutTenant((exec) =>
        commonRepo.ticketDirect(exec, {
          id: ticket.id,
          tokenHash: ticket.hash,
          userId: input.userId,
          ttlSeconds: COMMON_TICKET_TTL_SECONDS,
          ip: input.client.ip,
          auditId: newId(),
          requireMfa: config.enforced,
          now: now(),
        }),
      );
      return ok ? { step: 'ticket', ticketToken: ticket.token } : null;
    },

    /** The second step: exactly one of a code of the app and a recovery code. Answers the ticket cookie value. */
    async verify(input: {
      challengeToken: string | undefined;
      code?: string | undefined;
      recoveryCode?: string | undefined;
      client: ClientInfo;
    }): Promise<{ ticketToken: string }> {
      if ((input.code === undefined) === (input.recoveryCode === undefined)) {
        throw new MfaCodeRequiredError();
      }
      if (!input.challengeToken) throw new MfaChallengeInvalidError();
      const challengeHash = hashToken(input.challengeToken);
      const at = now();
      const ticket = await newTicket();
      if (input.code !== undefined) {
        // charged and audited BEFORE the code is looked at
        const attempt = await db.withoutTenant((exec) =>
          commonRepo.totpAttempt(exec, {
            challengeHash,
            maxPerChallenge: MFA_TRIES_PER_CHALLENGE,
            ip: input.client.ip,
            auditId: newId(),
            lockAuditId: newId(),
            now: at,
          }),
        );
        if (attempt.status === 'locked') throw new MfaLockedError(attempt.retryAfterSeconds);
        if (attempt.status !== 'ok') throw new MfaChallengeInvalidError();
        const step = matchTotpStep(keys().open(attempt.userId, attempt.sealed), input.code, at);
        if (step === null) throw new MfaCodeInvalidError();
        const result = await db.withoutTenant((exec) =>
          commonRepo.totpAccept(exec, {
            challengeHash,
            step,
            ticketId: ticket.id,
            ticketHash: ticket.hash,
            ticketTtlSeconds: COMMON_TICKET_TTL_SECONDS,
            ip: input.client.ip,
            auditId: newId(),
            now: at,
          }),
        );
        if (result === 'replayed') throw new MfaCodeInvalidError();
        if (result !== 'ok') throw new MfaChallengeInvalidError();
        return { ticketToken: ticket.token };
      }
      // something that cannot be a code is still COUNTED: it is hashed like any other and matches nothing
      const candidates = keys().recoveryCandidates(
        normalizeRecoveryCode(input.recoveryCode as string) ?? '',
      );
      const result = await db.withoutTenant((exec) =>
        commonRepo.recoveryUse(exec, {
          challengeHash,
          candidates,
          maxPerChallenge: MFA_TRIES_PER_CHALLENGE,
          ticketId: ticket.id,
          ticketHash: ticket.hash,
          ticketTtlSeconds: COMMON_TICKET_TTL_SECONDS,
          ip: input.client.ip,
          auditId: newId(),
          loginAuditId: newId(),
          now: at,
        }),
      );
      if (result.status === 'locked') throw new MfaLockedError(result.retryAfterSeconds);
      if (result.status === 'wrong') throw new MfaCodeInvalidError();
      if (result.status !== 'ok') throw new MfaChallengeInvalidError();
      return { ticketToken: ticket.token };
    },

    /** The colleges the authenticated person may enter. Only a LIVE ticket sees them. */
    async colleges(ticketToken: string | undefined): Promise<CommonCollege[]> {
      if (!ticketToken) throw new HandoffInvalidError();
      const rows = await db.withoutTenant((exec) =>
        commonRepo.colleges(exec, hashToken(ticketToken), now()),
      );
      if (rows === null) throw new HandoffInvalidError();
      return rows.map(collegeOf).sort((a, b) => a.displayName.localeCompare(b.displayName));
    },

    /**
     * The choice. The ticket is used up and the handoff code written in one call. The college is answered from the database (its
     * registered slug), never from the request. 404 for a college the person may not enter (the same answer for one that does not exist).
     */
    async choose(input: {
      ticketToken: string | undefined;
      tenantId: string;
      client: ClientInfo;
    }): Promise<{ slug: string; code: string; nonce: string }> {
      if (!input.ticketToken) throw new HandoffInvalidError();
      const code = await generateToken();
      const nonce = await generateToken();
      const result = await db.withoutTenant((exec) =>
        commonRepo.choose(exec, {
          ticketHash: hashToken(input.ticketToken as string),
          tenantId: input.tenantId,
          codeId: newId(),
          codeHash: hashToken(code),
          nonceHash: hashToken(nonce),
          ttlSeconds: HANDOFF_CODE_TTL_SECONDS,
          ip: input.client.ip,
          auditId: newId(),
          requireMfa: config.enforced,
          now: now(),
        }),
      );
      if (result.status === 'denied')
        throw new NotFoundError('college_not_found', 'College not found');
      if (result.status !== 'ok') throw new HandoffInvalidError();
      return { slug: result.slug, code, nonce };
    },

    /**
     * On the college host: the code and the nonce for a normal session, in one transaction. Every refusal is the same
     * HandoffInvalidError (nothing tells which check failed).
     */
    async exchange(input: {
      code: string;
      nonce: string;
      tenantId: string;
      client: ClientInfo;
    }): Promise<{
      token: string;
      signedIn: NonNullable<Awaited<ReturnType<CommonLoginRepository['exchange']>>>;
    }> {
      const token = await generateToken();
      const signedIn = await db.withoutTenant((exec) =>
        commonRepo.exchange(exec, {
          codeHash: hashToken(input.code),
          nonceHash: hashToken(input.nonce),
          tenantId: input.tenantId,
          sessionId: newId(),
          tokenHash: hashToken(token),
          idleSeconds: config.sessionIdleSeconds,
          absoluteSeconds: config.sessionAbsoluteSeconds,
          ip: input.client.ip,
          userAgent: input.client.userAgent,
          auditId: newId(),
          loginAuditId: newId(),
          requireMfa: config.enforced,
          now: now(),
        }),
      );
      if (!signedIn) throw new HandoffInvalidError();
      return { token, signedIn };
    },
  };
}
export type CommonLoginService = ReturnType<typeof createCommonLoginService>;
