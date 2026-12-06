import type { FastifyRequest } from 'fastify';
import { NotFoundError } from './errors';

// Route preHandlers that are not authorization. Authorization is declared per route with
// config.permission / config.authenticated / config.public (see core/authz/route-policy.ts).
export async function requireKnownHost(request: FastifyRequest): Promise<void> {
  // the common sign-in host is not a college and not the admin area: none of the college / admin auth routes work there
  if (request.hostInfo.kind === 'none' || request.hostInfo.kind === 'common') {
    throw new NotFoundError('tenant_not_found', 'Tenant not found');
  }
}

/** Routes of the common sign-in page: only the common host answers them. */
export async function requireCommonHost(request: FastifyRequest): Promise<void> {
  if (request.hostInfo.kind !== 'common') {
    throw new NotFoundError('not_found', 'Not found');
  }
}

/** The handoff exchange: only a college host. */
export async function requireTenantHost(request: FastifyRequest): Promise<void> {
  if (request.hostInfo.kind !== 'tenant' || !request.tenant) {
    throw new NotFoundError('tenant_not_found', 'Tenant not found');
  }
}
