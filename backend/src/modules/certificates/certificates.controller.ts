import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  CertificateApproveInputSchema,
  CertificateListQuerySchema,
  CertificateParamsSchema,
  CertificateRevokeInputSchema,
  CertificateVerifyParamsSchema,
  ProgramLearnerParamsSchema,
  TrainingPageQuerySchema,
} from '../../contracts';
import { contextFrom } from '../../core/context';
import type { CertificatesService } from './certificates.service';

const as = <T>(v: unknown) => v as T;
type Id = { Params: Static<typeof CertificateParamsSchema> };
type Page = { Querystring: Static<typeof TrainingPageQuerySchema> };

export function createCertificatesController(deps: { certificatesService: CertificatesService }) {
  const { certificatesService: svc } = deps;
  return {
    approve: async (
      request: FastifyRequest<{
        Params: Static<typeof ProgramLearnerParamsSchema>;
        Body: Static<typeof CertificateApproveInputSchema>;
      }>,
      reply: FastifyReply,
    ) => {
      const r = await svc.approve(
        contextFrom(request),
        request.params.programId,
        request.params.membershipId,
        request.body.requestKey,
      );
      return reply.code(r.created ? 201 : 200).send(as<never>(r.certificate));
    },
    list: async (
      request: FastifyRequest<{ Querystring: Static<typeof CertificateListQuerySchema> }>,
    ) => as<never>(await svc.list(contextFrom(request), request.query)),
    get: async (request: FastifyRequest<Id>) =>
      as<never>(await svc.get(contextFrom(request), request.params.certificateId)),
    revoke: async (
      request: FastifyRequest<Id & { Body: Static<typeof CertificateRevokeInputSchema> }>,
    ) =>
      as<never>(
        await svc.revoke(contextFrom(request), request.params.certificateId, request.body.reason),
      ),
    pdf: async (request: FastifyRequest<Id>, reply: FastifyReply) =>
      reply
        .code(202)
        .send(as<never>(await svc.requestPdf(contextFrom(request), request.params.certificateId))),
    download: async (request: FastifyRequest<Id>) =>
      as<never>(await svc.downloadLink(contextFrom(request), request.params.certificateId, false)),
    mine: async (request: FastifyRequest<Page>) =>
      as<never>(await svc.listMine(contextFrom(request), request.query)),
    mineDownload: async (request: FastifyRequest<Id>) =>
      as<never>(await svc.downloadLink(contextFrom(request), request.params.certificateId, true)),
    verify: async (
      request: FastifyRequest<{ Params: Static<typeof CertificateVerifyParamsSchema> }>,
      reply: FastifyReply,
    ) => {
      const r = await svc.verify(request.params.code);
      // the answer about one certificate must never be cached by a browser, proxy or CDN: a revocation applies at once
      void reply.header('Cache-Control', 'no-store');
      return as<never>(r);
    },
    platformPending: async (request: FastifyRequest<Page>) =>
      as<never>(await svc.platformPending(contextFrom(request), request.query)),
    platformApprove: async (request: FastifyRequest<Id>) =>
      as<never>(await svc.platformApprove(contextFrom(request), request.params.certificateId)),
  };
}
export type CertificatesController = ReturnType<typeof createCertificatesController>;
