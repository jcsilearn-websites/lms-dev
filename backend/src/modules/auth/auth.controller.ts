import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  AcceptInviteRequestSchema,
  ChangePasswordRequestSchema,
  CommonChooseRequestSchema,
  ForgotPasswordRequestSchema,
  HandoffExchangeRequestSchema,
  InviteRequestSchema,
  LoginRequestSchema,
  MemberParamsSchema,
  MfaEnrolConfirmRequestSchema,
  MfaEnrolStartRequestSchema,
  MfaResetFileSchema,
  MfaStepUpRequestSchema,
  MfaVerifyRequestSchema,
  ResetPasswordRequestSchema,
} from '../../contracts';
import { clientInfo, contextFrom } from '../../core/context';
import { NotFoundError } from '../../core/errors';
import { buildOrigin } from '../../core/host';
import { COMMON_TICKET_TTL_SECONDS, type CommonLoginService } from './auth.common.service';
import { MfaLockedError } from './auth.errors';
import {
  MFA_CHALLENGE_TTL_SECONDS,
  MFA_ENROL_CHALLENGE_TTL_SECONDS,
  type MfaService,
  type MfaSignIn,
} from './auth.mfa.service';
import type { MfaResetService } from './auth.mfa-reset.service';
import { type AuthService, type HostScope, meResponse } from './auth.service';

export interface SessionCookieConfig {
  name: string;
  secure: boolean;
}

// Reads the validated request, calls the service, maps the result to the response DTO and sets or
// clears the session cookie. No DB access, no business rules.
export function createAuthController(deps: {
  authService: AuthService;
  mfaService: MfaService;
  mfaResetService: MfaResetService;
  commonLogin: CommonLoginService;
  cookie: SessionCookieConfig;
  baseDomain: string;
  /** development only (APP_PUBLIC_PORT): the port of the college hosts in a handoff address; production URLs have none */
  publicPort?: number | undefined;
}) {
  const { authService, mfaService, mfaResetService, commonLogin, cookie, baseDomain } = deps;

  const cookieOptions = {
    httpOnly: true,
    secure: cookie.secure,
    sameSite: 'lax' as const,
    path: '/',
  };

  // the "password was right" cookie of a sign-in in progress: never sent cross-site, minutes long
  const challengeName = cookie.secure ? '__Host-mfa' : 'mfa';
  const challengeOptions = { ...cookieOptions, sameSite: 'strict' as const };

  const challengeOf = (request: FastifyRequest): string | undefined =>
    request.cookies[challengeName];
  const setChallenge = (reply: FastifyReply, token: string, seconds: number) =>
    reply.setCookie(challengeName, token, { ...challengeOptions, maxAge: seconds });

  // the ticket of a common sign-in (after the password and any second step, before a college is chosen): host-only, never cross-site
  const ticketName = cookie.secure ? '__Host-cl' : 'cl';
  const ticketOptions = { ...cookieOptions, sameSite: 'strict' as const };
  const setTicket = (reply: FastifyReply, token: string) =>
    reply.setCookie(ticketName, token, { ...ticketOptions, maxAge: COMMON_TICKET_TTL_SECONDS });

  /** The last step of a common sign-in: a ticket (NOT a session) and the colleges the person may choose from. */
  async function ticketIssued(reply: FastifyReply, ticketToken: string) {
    setTicket(reply, ticketToken);
    reply.clearCookie(challengeName, challengeOptions);
    return { step: 'select' as const, colleges: await commonLogin.colleges(ticketToken) };
  }

  const tenantOf = (request: FastifyRequest) =>
    request.tenant ? { id: request.tenant.id, slug: request.tenant.slug } : null;

  /** A second step succeeded: the session cookie replaces the challenge cookie. */
  function signedIn(request: FastifyRequest, reply: FastifyReply, result: MfaSignIn) {
    const s = result.signedIn;
    reply.setCookie(cookie.name, result.token, { ...cookieOptions, expires: s.expiresAt });
    reply.clearCookie(challengeName, challengeOptions);
    return meResponse({
      user: { id: s.userId, email: s.email, displayName: s.displayName },
      tenant: tenantOf(request),
      role: s.role,
      isPlatformAdmin: s.isPlatformAdmin,
    });
  }

  /** A locked factor says when to try again. */
  async function withRetryAfter<T>(reply: FastifyReply, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      if (err instanceof MfaLockedError) {
        reply.header('retry-after', String(Math.max(1, err.retryAfterSeconds)));
      }
      throw err;
    }
  }

  function scopeOf(request: FastifyRequest): HostScope {
    const origin = buildOrigin(request.hostInfo, baseDomain, cookie.secure);
    if (!origin) throw new NotFoundError('tenant_not_found', 'Tenant not found');
    const t = request.tenant;
    return { tenant: t ? { id: t.id, slug: t.slug } : null, origin };
  }

  return {
    login: async (
      request: FastifyRequest<{ Body: Static<typeof LoginRequestSchema> }>,
      reply: FastifyReply,
    ) => {
      const result = await authService.login({
        email: request.body.email,
        password: request.body.password,
        tenant: tenantOf(request),
        client: clientInfo(request),
      });
      if (result.kind === 'challenge') {
        if (result.step === 'totp') {
          setChallenge(reply, result.challengeToken, MFA_CHALLENGE_TTL_SECONDS);
        }
        reply.status(202);
        return { step: result.step };
      }
      reply.setCookie(cookie.name, result.token, { ...cookieOptions, expires: result.expiresAt });
      return result.me;
    },

    // ---- the common sign-in page (docs/adr/0027-common-login.md): the common host only; no session is ever created here
    commonLogin: async (
      request: FastifyRequest<{ Body: Static<typeof LoginRequestSchema> }>,
      reply: FastifyReply,
    ) => {
      const result = await authService.loginCommon({
        email: request.body.email,
        password: request.body.password,
        client: clientInfo(request),
      });
      if (result.kind === 'challenge') {
        if (result.step === 'totp') {
          setChallenge(reply, result.challengeToken, MFA_CHALLENGE_TTL_SECONDS);
        }
        reply.status(202);
        return { step: result.step };
      }
      return ticketIssued(reply, result.ticketToken);
    },

    commonVerify: async (
      request: FastifyRequest<{ Body: Static<typeof MfaVerifyRequestSchema> }>,
      reply: FastifyReply,
    ) =>
      withRetryAfter(reply, async () => {
        const { ticketToken } = await commonLogin.verify({
          challengeToken: challengeOf(request),
          code: request.body.code,
          recoveryCode: request.body.recoveryCode,
          client: clientInfo(request),
        });
        return ticketIssued(reply, ticketToken);
      }),

    commonColleges: async (request: FastifyRequest) => ({
      step: 'select' as const,
      colleges: await commonLogin.colleges(request.cookies[ticketName]),
    }),

    commonChoose: async (
      request: FastifyRequest<{ Body: Static<typeof CommonChooseRequestSchema> }>,
      reply: FastifyReply,
    ) => {
      const chosen = await commonLogin.choose({
        ticketToken: request.cookies[ticketName],
        tenantId: request.body.tenantId,
        client: clientInfo(request),
      });
      reply.clearCookie(ticketName, ticketOptions);
      // The target is built ONLY from the college's registered slug (answered by the database) and the configured base domain:
      // nothing of the request reaches it except the NUMERIC port of the common host the person is on (the Host header, validated by
      // parseHost): in development the browser's own port (5173) is the college's port too, behind the proxy there is none in the Host
      // (production: https, no port). APP_PUBLIC_PORT is only the fallback. The nonce is in the fragment: no server ever receives it.
      const ownPort = 'portSuffix' in request.hostInfo ? request.hostInfo.portSuffix : '';
      const origin = buildOrigin(
        {
          kind: 'tenant',
          slug: chosen.slug,
          portSuffix: ownPort || (deps.publicPort ? `:${deps.publicPort}` : ''),
        },
        baseDomain,
        cookie.secure,
      );
      if (!origin) throw new NotFoundError('college_not_found', 'College not found');
      return { redirectUrl: `${origin}/auth/handoff?code=${chosen.code}#n=${chosen.nonce}` };
    },

    /** On a college host: the one-time code (and the nonce) for a normal session on THIS host. */
    handoffExchange: async (
      request: FastifyRequest<{ Body: Static<typeof HandoffExchangeRequestSchema> }>,
      reply: FastifyReply,
    ) => {
      const tenant = request.tenant;
      if (!tenant) throw new NotFoundError('tenant_not_found', 'Tenant not found');
      const result = await commonLogin.exchange({
        code: request.body.code,
        nonce: request.body.nonce,
        tenantId: tenant.id,
        client: clientInfo(request),
      });
      const s = result.signedIn;
      reply.setCookie(cookie.name, result.token, { ...cookieOptions, expires: s.expiresAt });
      return meResponse({
        user: { id: s.userId, email: s.email, displayName: s.displayName },
        tenant: { id: tenant.id, slug: tenant.slug },
        role: s.role,
        isPlatformAdmin: s.isPlatformAdmin,
      });
    },

    mfaVerify: async (
      request: FastifyRequest<{ Body: Static<typeof MfaVerifyRequestSchema> }>,
      reply: FastifyReply,
    ) =>
      withRetryAfter(reply, async () => {
        const result = await mfaService.verify({
          challengeToken: challengeOf(request),
          code: request.body.code,
          recoveryCode: request.body.recoveryCode,
          tenant: tenantOf(request),
          client: clientInfo(request),
        });
        return signedIn(request, reply, result);
      }),

    mfaEnrolStart: async (
      request: FastifyRequest<{ Body: Static<typeof MfaEnrolStartRequestSchema> }>,
      reply: FastifyReply,
    ) => {
      const { challengeToken, ...secret } = await mfaService.startEnrolment({
        token: request.body.token,
        password: request.body.password,
        tenant: tenantOf(request),
        client: clientInfo(request),
      });
      setChallenge(reply, challengeToken, MFA_ENROL_CHALLENGE_TTL_SECONDS);
      return secret;
    },

    mfaEnrolConfirm: async (
      request: FastifyRequest<{ Body: Static<typeof MfaEnrolConfirmRequestSchema> }>,
      reply: FastifyReply,
    ) => {
      const result = await mfaService.confirmEnrolment({
        challengeToken: challengeOf(request),
        code: request.body.code,
        tenant: tenantOf(request),
        client: clientInfo(request),
      });
      return { recoveryCodes: result.recoveryCodes, me: signedIn(request, reply, result) };
    },

    mfaStatus: async (request: FastifyRequest) => mfaService.status(contextFrom(request)),

    mfaStepUp: async (
      request: FastifyRequest<{ Body: Static<typeof MfaStepUpRequestSchema> }>,
      reply: FastifyReply,
    ) => withRetryAfter(reply, () => mfaService.stepUp(contextFrom(request), request.body)),

    mfaReplaceStart: async (request: FastifyRequest, reply: FastifyReply) => {
      const { challengeToken, ...secret } = await mfaService.startReplacement(contextFrom(request));
      setChallenge(reply, challengeToken, MFA_ENROL_CHALLENGE_TTL_SECONDS);
      return secret;
    },

    mfaReplaceConfirm: async (
      request: FastifyRequest<{ Body: Static<typeof MfaEnrolConfirmRequestSchema> }>,
      reply: FastifyReply,
    ) => {
      await mfaService.confirmReplacement(contextFrom(request), {
        challengeToken: challengeOf(request),
        code: request.body.code,
      });
      reply.clearCookie(challengeName, challengeOptions);
      return { status: 'ok' };
    },

    mfaRecoveryCodes: async (request: FastifyRequest) => ({
      recoveryCodes: await mfaService.regenerateRecoveryCodes(contextFrom(request)),
    }),

    mfaDisable: async (request: FastifyRequest) => {
      await mfaService.disable(contextFrom(request));
      return { status: 'ok' };
    },

    mfaResetList: async (
      request: FastifyRequest<{ Querystring: { limit?: number; after?: string } }>,
    ) => mfaResetService.list(contextFrom(request), request.query),

    mfaResetFile: async (
      request: FastifyRequest<{ Body: Static<typeof MfaResetFileSchema> }>,
      reply: FastifyReply,
    ) => {
      const filed = await mfaResetService.file(contextFrom(request), request.body.email);
      reply.status(202);
      return { request: filed };
    },

    mfaResetDecide:
      (action: 'approve' | 'reject' | 'cancel') =>
      async (request: FastifyRequest<{ Params: { id: string } }>) => ({
        request: await mfaResetService.decide(contextFrom(request), request.params.id, action),
      }),

    logout: async (request: FastifyRequest, reply: FastifyReply) => {
      await authService.logout(contextFrom(request));
      reply.clearCookie(cookie.name, cookieOptions);
      return { status: 'ok' };
    },

    me: async (request: FastifyRequest) => {
      const t = request.tenant;
      return authService.me(contextFrom(request), t ? { id: t.id, slug: t.slug } : null);
    },

    forgot: async (
      request: FastifyRequest<{ Body: Static<typeof ForgotPasswordRequestSchema> }>,
      reply: FastifyReply,
    ) => {
      await authService.requestPasswordReset({
        email: request.body.email,
        scope: scopeOf(request),
        client: clientInfo(request),
      });
      reply.status(202);
      return { status: 'accepted' };
    },

    reset: async (request: FastifyRequest<{ Body: Static<typeof ResetPasswordRequestSchema> }>) => {
      await authService.resetPassword({
        token: request.body.token,
        newPassword: request.body.newPassword,
        scope: scopeOf(request),
        client: clientInfo(request),
      });
      return { status: 'ok' };
    },

    change: async (
      request: FastifyRequest<{ Body: Static<typeof ChangePasswordRequestSchema> }>,
    ) => {
      await authService.changePassword(contextFrom(request), request.body);
      return { status: 'ok' };
    },

    invite: async (
      request: FastifyRequest<{ Body: Static<typeof InviteRequestSchema> }>,
      reply: FastifyReply,
    ) => {
      await authService.createInvite(contextFrom(request), {
        ...request.body,
        scope: scopeOf(request),
      });
      reply.status(201);
      return { status: 'invited' };
    },

    resendInvite: async (
      request: FastifyRequest<{ Params: Static<typeof MemberParamsSchema> }>,
    ) => {
      await authService.resendInvite(contextFrom(request), request.params.userId, scopeOf(request));
      return { status: 'invited' };
    },

    acceptInvite: async (
      request: FastifyRequest<{ Body: Static<typeof AcceptInviteRequestSchema> }>,
    ) => {
      if (!request.tenant) throw new NotFoundError('tenant_not_found', 'Tenant not found');
      await authService.acceptInvite({
        token: request.body.token,
        password: request.body.password,
        tenantId: request.tenant.id,
        client: clientInfo(request),
      });
      return { status: 'accepted' };
    },

    unlock: async (request: FastifyRequest<{ Params: { userId: string } }>) => {
      await authService.unlockMember(contextFrom(request), request.params.userId);
      return { status: 'ok' };
    },
  };
}
export type AuthController = ReturnType<typeof createAuthController>;
