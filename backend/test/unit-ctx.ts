import { type Mock, vi } from 'vitest';
import type { RequestContext } from '../src/core/context';
import { newId } from '../src/core/uuid';

// Shared by the service unit tests: a request context and a recording audit service.
export const TENANT = newId();
export const USER = newId();
export const ctx = (over: Partial<RequestContext> = {}): RequestContext => ({
  userId: USER,
  tenantId: TENANT,
  role: 'institution_admin',
  isPlatformAdmin: false,
  sessionId: 's',
  email: 'a@x.test',
  displayName: 'A',
  ip: null,
  userAgent: null,
  ...over,
});
export const member = (): RequestContext => ctx({ role: 'member' });
export const platformCtx = (): RequestContext =>
  ctx({ tenantId: null, role: null, isPlatformAdmin: true });
export const fakeAudit = (): { recordIn: Mock } => ({ recordIn: vi.fn(async () => undefined) });
/** a unique violation as pg reports it */
export const unique = (constraint: string) =>
  Object.assign(new Error('duplicate key'), { code: '23505', constraint });
