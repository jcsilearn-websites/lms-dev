import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { CertificatesController } from './certificates.controller';
import * as s from './certificates.schemas';

// URL + method + TypeBox schemas + route declaration only; no logic.
const read = { permission: 'certificate.read' } as const;
const approve = { permission: 'certificate.approve', stepUp: true } as const;
const revoke = { permission: 'certificate.revoke', stepUp: true } as const;
const pdf = { permission: 'certificate.approve' } as const;
const platformRead = { permission: 'platform.certificate.approve' } as const;
const platformWrite = { permission: 'platform.certificate.approve', stepUp: true } as const;

export function createCertificatesRoutes(deps: {
  certificatesController: CertificatesController;
}): FastifyPluginAsyncTypebox {
  const { certificatesController: c } = deps;
  return async (app) => {
    app.post(
      '/training-programs/:programId/learners/:membershipId/certificate',
      { config: approve, schema: s.approveSchema },
      c.approve,
    );
    app.get('/certificates', { config: read, schema: s.listSchema }, c.list);
    // PUBLIC: no session, no host rule. The number is the only key; 30 checks a minute per address across every API instance.
    app.get(
      '/certificates/verify/:code',
      {
        config: { public: true, strictRateLimit: { max: 30, windowMs: 60_000 } },
        schema: s.verifySchema,
      },
      c.verify,
    );
    app.get('/certificates/:certificateId', { config: read, schema: s.getSchema }, c.get);
    app.post(
      '/certificates/:certificateId/revoke',
      { config: revoke, schema: s.revokeSchema },
      c.revoke,
    );
    app.post('/certificates/:certificateId/pdf', { config: pdf, schema: s.pdfSchema }, c.pdf);
    app.get(
      '/certificates/:certificateId/download',
      { config: read, schema: s.downloadSchema },
      c.download,
    );
    app.get('/me/certificates', { config: { authenticated: true }, schema: s.mineSchema }, c.mine);
    app.get(
      '/me/certificates/:certificateId/download',
      { config: { authenticated: true }, schema: s.downloadSchema },
      c.mineDownload,
    );
    app.get(
      '/platform/certificates/pending',
      { config: platformRead, schema: s.platformPendingSchema },
      c.platformPending,
    );
    app.post(
      '/platform/certificates/:certificateId/approve',
      { config: platformWrite, schema: s.platformApproveSchema },
      c.platformApprove,
    );
  };
}
