import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  AskBodySchema,
  CorpusInputSchema,
  CorpusParamsSchema,
  CorpusPatchSchema,
  DocumentInputSchema,
  DocumentParamsSchema,
  DocumentPatchSchema,
  GoldInputSchema,
  GoldParamsSchema,
  GoldPatchSchema,
  RagParamsSchema,
  SampleBodySchema,
  UpdateAilabSettingsSchema,
} from '../../contracts';
import { AILAB_LIMITS } from '../../contracts';
import { contextFrom } from '../../core/context';
import { hasUnstorableText } from '../../core/unstorable-text';
import { UploadFileError } from './ailab.errors';
import type { AilabService } from './ailab.service';
import type { RagService } from './llm/rag.service';
import type { SampleService } from './llm/sample.service';

type Corpus = { Params: Static<typeof CorpusParamsSchema> };

/** A small text file, read whole but bounded (4 bytes a character at most). The size limit cuts a stream off without failing it. */
async function readText(file: {
  file: NodeJS.ReadableStream & { truncated?: boolean };
  filename?: string;
}): Promise<string> {
  const max = AILAB_LIMITS.documentChars * 4;
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of file.file) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += b.length;
    if (size > max) {
      throw new UploadFileError('file_too_large', 'A document can have at most 50,000 characters');
    }
    parts.push(b);
  }
  if (file.file.truncated) throw new UploadFileError('file_too_large', 'The file is too large');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts));
  return text;
}

export function createAilabController(deps: {
  ailabService: AilabService;
  ragService: RagService;
  sampleService: SampleService;
}) {
  const { ailabService: svc, ragService: rag, sampleService: sample } = deps;
  return {
    status: async (request: FastifyRequest) => svc.status(contextFrom(request)),
    getSettings: async (request: FastifyRequest) => svc.getSettings(contextFrom(request)),
    patchSettings: async (
      request: FastifyRequest<{ Body: Static<typeof UpdateAilabSettingsSchema> }>,
    ) => svc.updateSettings(contextFrom(request), request.body),

    listCorpora: async (request: FastifyRequest) => rag.listCorpora(contextFrom(request)),
    getCorpus: async (request: FastifyRequest<Corpus>) =>
      rag.getCorpus(contextFrom(request), request.params.corpusId),
    evaluate: async (request: FastifyRequest<Corpus & { Body: Static<typeof RagParamsSchema> }>) =>
      rag.evaluate(contextFrom(request), request.params.corpusId, request.body),
    ask: async (request: FastifyRequest<Corpus & { Body: Static<typeof AskBodySchema> }>) =>
      rag.ask(contextFrom(request), request.params.corpusId, request.body),
    leaderboard: async (request: FastifyRequest<Corpus>) =>
      rag.leaderboard(contextFrom(request), request.params.corpusId),
    sample: async (request: FastifyRequest<{ Body: Static<typeof SampleBodySchema> }>) =>
      sample.sample(contextFrom(request), request.body),

    listManaged: async (request: FastifyRequest) => rag.listManaged(contextFrom(request)),
    detail: async (request: FastifyRequest<Corpus>) =>
      rag.detail(contextFrom(request), request.params.corpusId),
    createCorpus: async (
      request: FastifyRequest<{ Body: Static<typeof CorpusInputSchema> }>,
      reply: FastifyReply,
    ) => reply.code(201).send(await rag.createCorpus(contextFrom(request), request.body)),
    patchCorpus: async (
      request: FastifyRequest<Corpus & { Body: Static<typeof CorpusPatchSchema> }>,
    ) => rag.patchCorpus(contextFrom(request), request.params.corpusId, request.body),
    addDocument: async (
      request: FastifyRequest<Corpus & { Body: Static<typeof DocumentInputSchema> }>,
      reply: FastifyReply,
    ) =>
      reply
        .code(201)
        .send(await rag.addDocument(contextFrom(request), request.params.corpusId, request.body)),
    uploadDocument: async (request: FastifyRequest<Corpus>, reply: FastifyReply) => {
      if (!request.isMultipart())
        throw new UploadFileError('no_file', 'Send the file as multipart form data');
      const file = await request.file();
      if (!file) throw new UploadFileError('no_file', 'Send the file as multipart form data');
      const name = file.filename ?? 'document.txt';
      if (!/\.(txt|md)$/i.test(name)) {
        file.file.resume();
        throw new UploadFileError('unsupported_file', 'Only .txt and .md files can be added');
      }
      let body: string;
      try {
        body = await readText(file);
      } catch (err) {
        file.file.resume();
        if (err instanceof UploadFileError) throw err;
        throw new UploadFileError('unsupported_file', 'The file is not valid UTF-8 text');
      }
      if (hasUnstorableText([name, body]))
        throw new UploadFileError('unsupported_file', 'The file is not a plain text file');
      if (body.trim().length === 0) throw new UploadFileError('empty_file', 'The file is empty');
      if (body.length > AILAB_LIMITS.documentChars)
        throw new UploadFileError(
          'file_too_large',
          'A document can have at most 50,000 characters',
        );
      const title =
        name
          .replace(/\.(txt|md)$/i, '')
          .trim()
          .slice(0, 200) || 'Document';
      return reply
        .code(201)
        .send(
          await rag.addDocument(contextFrom(request), request.params.corpusId, { title, body }),
        );
    },
    patchDocument: async (
      request: FastifyRequest<{
        Params: Static<typeof DocumentParamsSchema>;
        Body: Static<typeof DocumentPatchSchema>;
      }>,
    ) => rag.patchDocument(contextFrom(request), request.params.documentId, request.body),
    deleteDocument: async (
      request: FastifyRequest<{ Params: Static<typeof DocumentParamsSchema> }>,
      reply: FastifyReply,
    ) => {
      await rag.deleteDocument(contextFrom(request), request.params.documentId);
      return reply.code(204).send();
    },
    addGold: async (
      request: FastifyRequest<Corpus & { Body: Static<typeof GoldInputSchema> }>,
      reply: FastifyReply,
    ) =>
      reply
        .code(201)
        .send(await rag.addGold(contextFrom(request), request.params.corpusId, request.body)),
    patchGold: async (
      request: FastifyRequest<{
        Params: Static<typeof GoldParamsSchema>;
        Body: Static<typeof GoldPatchSchema>;
      }>,
    ) => rag.patchGold(contextFrom(request), request.params.goldId, request.body),
    deleteGold: async (
      request: FastifyRequest<{ Params: Static<typeof GoldParamsSchema> }>,
      reply: FastifyReply,
    ) => {
      await rag.deleteGold(contextFrom(request), request.params.goldId);
      return reply.code(204).send();
    },
  };
}
export type AilabController = ReturnType<typeof createAilabController>;
