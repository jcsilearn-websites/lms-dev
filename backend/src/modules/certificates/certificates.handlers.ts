import type { HandlerMap } from '../../core/handlers';
import type { CertificatesService } from './certificates.service';

// certificates.pdf: makes the PDF of one certificate (idempotent: deterministic bytes under a fixed key; retried with backoff by the queue).
// certificates.purge_pdfs: scheduled; deletes the objects of erased holders and revoked certificates, then clears their keys.
export function createCertificatesHandlers(deps: {
  certificatesService: CertificatesService;
  purge: { everyMs: number };
}): HandlerMap {
  const { certificatesService, purge } = deps;
  return {
    'certificates.pdf': {
      run: async (payload, ctx) => {
        const { certificateId } = payload as { certificateId: string };
        if (!ctx.tenantId) throw new Error('certificates.pdf needs a tenant');
        return certificatesService.buildPdf(ctx.tenantId, certificateId, ctx);
      },
    },
    'certificates.purge_pdfs': {
      everyMs: purge.everyMs,
      run: async (_payload, ctx) => {
        const r = await certificatesService.purgePdfs({ signal: ctx.signal });
        return { purged: r.purged };
      },
    },
  };
}
