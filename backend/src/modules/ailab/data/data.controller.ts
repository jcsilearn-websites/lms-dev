import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  DataAttemptBodySchema,
  DataChallengeInputSchema,
  DataChallengeParamsSchema,
  DataChallengePatchSchema,
  DataFileParamsSchema,
  DataMemberParamsSchema,
} from '../../../contracts';
import { DATA_LIMITS } from '../../../contracts';
import { contextFrom } from '../../../core/context';
import { contentDisposition } from '../../../core/storage';
import { UploadFileError, UploadTooLargeError } from '../ailab.errors';
import type { DataService } from './data.service';
import type { ProjectService } from './project/project.service';

type Challenge = { Params: Static<typeof DataChallengeParamsSchema> };

/** the upload, read whole but bounded: the size limit of the multipart plugin cuts a stream off without failing it, so `truncated` is checked */
async function readUpload(file: {
  file: NodeJS.ReadableStream & { truncated?: boolean };
}): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of file.file) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += b.length;
    if (size > DATA_LIMITS.projectUploadBytes) {
      throw new UploadTooLargeError('A project can be at most 5 MB as a ZIP');
    }
    parts.push(b);
  }
  if (file.file.truncated) throw new UploadTooLargeError('A project can be at most 5 MB as a ZIP');
  return Buffer.concat(parts);
}

/** headers of a download: an attachment, private, never stored, a deterministic ETag; 304 when the client still has it */
function download(
  request: FastifyRequest,
  reply: FastifyReply,
  etag: string,
  name: string,
  type: string,
): boolean {
  void reply
    .header('etag', etag)
    .header('cache-control', 'private, no-store')
    .header('x-content-type-options', 'nosniff')
    .header('content-type', type)
    .header('content-disposition', contentDisposition(name, false));
  if (request.headers['if-none-match'] === etag) {
    void reply.code(304).send();
    return true;
  }
  return false;
}

export function createDataController(deps: {
  dataService: DataService;
  projectService: ProjectService;
}) {
  const { dataService: svc, projectService: project } = deps;
  return {
    list: async (request: FastifyRequest) => svc.list(contextFrom(request)),
    detail: async (request: FastifyRequest<Challenge>) =>
      svc.detail(contextFrom(request), request.params.challengeId),
    file: async (
      request: FastifyRequest<{ Params: Static<typeof DataFileParamsSchema> }>,
      reply: FastifyReply,
    ) => {
      const f = await svc.file(
        contextFrom(request),
        request.params.challengeId,
        request.params.name,
      );
      if (download(request, reply, f.etag, f.name, f.contentType)) return reply;
      return reply.send(f.content);
    },
    zip: async (request: FastifyRequest<Challenge>, reply: FastifyReply) => {
      const z = await svc.zip(contextFrom(request), request.params.challengeId);
      if (download(request, reply, z.etag, z.name, 'application/zip')) {
        z.stream.destroy();
        return reply;
      }
      return reply.send(z.stream);
    },
    attempt: async (
      request: FastifyRequest<Challenge & { Body: Static<typeof DataAttemptBodySchema> }>,
    ) => svc.attempt(contextFrom(request), request.params.challengeId, request.body),
    attempts: async (request: FastifyRequest<Challenge>) =>
      svc.attempts(contextFrom(request), request.params.challengeId),
    leaderboard: async (request: FastifyRequest<Challenge>) =>
      svc.leaderboard(contextFrom(request), request.params.challengeId),

    managedList: async (request: FastifyRequest) => svc.managedList(contextFrom(request)),
    install: async (
      request: FastifyRequest<{ Body: Static<typeof DataChallengeInputSchema> }>,
      reply: FastifyReply,
    ) => reply.code(201).send(await svc.install(contextFrom(request), request.body.key)),
    patch: async (
      request: FastifyRequest<Challenge & { Body: Static<typeof DataChallengePatchSchema> }>,
    ) => svc.patch(contextFrom(request), request.params.challengeId, request.body),
    answerKey: async (request: FastifyRequest<{ Params: Static<typeof DataMemberParamsSchema> }>) =>
      svc.answerKey(contextFrom(request), request.params.challengeId, request.params.memberId),

    projectCheck: async (request: FastifyRequest) => {
      if (!request.isMultipart())
        throw new UploadFileError('no_file', 'Send the file as multipart form data');
      const file = await request.file();
      if (file?.fieldname !== 'file')
        throw new UploadFileError('no_file', 'Send the project as the form field "file"');
      let bytes: Buffer;
      try {
        bytes = await readUpload(file);
      } catch (err) {
        file.file.resume();
        throw err;
      }
      return project.check(contextFrom(request), bytes);
    },
    projectChecks: async (request: FastifyRequest) => project.list(contextFrom(request)),
  };
}
export type DataController = ReturnType<typeof createDataController>;
