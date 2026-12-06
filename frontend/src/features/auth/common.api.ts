import type {
  CommonChooseResponse,
  CommonColleges,
  LoginChallenge,
  LoginRequest,
  MeResponse,
} from '@lms/backend/contracts';
import { api, type BusyRetry } from '../../shared/api/client';
import { signInRetry } from '../../shared/api/signInRetry';
import type { SecondFactor } from '../../shared/mfa/CodeForm';

// The common sign-in page's calls (docs/adr/0027-common-login.md). No session exists on this host: the answers are the next step, or
// the colleges of a fully authenticated person.

/** 200 = authenticated: the colleges to choose from. 202 `{ step }` = a second step is needed. */
export const commonLogin = (body: LoginRequest, onBusy?: BusyRetry['onBusy']) =>
  api<CommonColleges | LoginChallenge>('/auth/common/login', {
    method: 'POST',
    body,
    anonymousOk: true,
    retryBusy: signInRetry(onBusy),
  });

export const commonVerify = (factor: SecondFactor, onBusy?: BusyRetry['onBusy']) =>
  api<CommonColleges>('/auth/common/mfa/verify', {
    method: 'POST',
    body: factor,
    anonymousOk: true,
    retryBusy: signInRetry(onBusy),
  });

export const commonColleges = () =>
  api<CommonColleges>('/auth/common/colleges', { anonymousOk: true });

export const chooseCollege = (tenantId: string) =>
  api<CommonChooseResponse>('/auth/common/choose', {
    method: 'POST',
    body: { tenantId },
    anonymousOk: true,
  });

/** On a college host: the one-time code (query) and the nonce (fragment) for a session on this host. */
export const exchangeHandoff = (code: string, nonce: string) =>
  api<MeResponse>('/auth/handoff/exchange', {
    method: 'POST',
    body: { code, nonce },
    anonymousOk: true,
  });
