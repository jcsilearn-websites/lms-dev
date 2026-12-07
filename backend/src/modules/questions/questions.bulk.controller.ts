import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  BulkErrorsQuerySchema,
  BulkImportParamsSchema,
  BulkUploadQuerySchema,
  QuestionCourseParamsSchema,
} from '../../contracts';
import { contextFrom } from '../../core/context';
import type { QuestionBulkService } from './questions.bulk.service';
import { QuestionImportFileError } from './questions.errors';

type Course = { Params: Static<typeof QuestionCourseParamsSchema> };
type Import = { Params: Static<typeof BulkImportParamsSchema> };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const CSV = 'text/csv; charset=utf-8';

const download = (reply: FastifyReply, type: string, name: string) => {
  void reply
    .header('content-type', type)
    .header('content-disposition', `attachment; filename="${name}"`);
};
const noFile = () =>
  new QuestionImportFileError(400, 'no_file', 'Send the file as multipart form data');

export function createQuestionBulkController(deps: { questionBulkService: QuestionBulkService }) {
  const { questionBulkService: svc } = deps;
  const args = (request: FastifyRequest<Import>) =>
    [contextFrom(request), request.params.courseId, request.params.importId] as const;
  return {
    templateCsv: async (request: FastifyRequest<Course>, reply: FastifyReply) => {
      const body = await svc.templateCsv(contextFrom(request), request.params.courseId);
      download(reply, CSV, 'question-bank-template.csv');
      return body;
    },
    templateXlsx: async (request: FastifyRequest<Course>, reply: FastifyReply) => {
      const body = await svc.templateXlsx(contextFrom(request), request.params.courseId);
      download(reply, XLSX, 'question-bank-template.xlsx');
      return reply.send(body);
    },
    upload: async (
      request: FastifyRequest<Course & { Querystring: Static<typeof BulkUploadQuerySchema> }>,
      reply: FastifyReply,
    ) => {
      if (!request.isMultipart()) throw noFile();
      const file = await request.file();
      if (!file) throw noFile();
      const imp = await svc.upload(
        contextFrom(request),
        request.params.courseId,
        request.query.requestKey,
        { name: file.filename ?? '', stream: file.file },
      );
      reply.status(202);
      return imp;
    },
    get: async (request: FastifyRequest<Import>) => svc.get(...args(request)),
    errors: async (
      request: FastifyRequest<Import & { Querystring: Static<typeof BulkErrorsQuerySchema> }>,
    ) => svc.errors(...args(request), request.query),
    errorsCsv: async (request: FastifyRequest<Import>, reply: FastifyReply) => {
      const csv = await svc.errorsCsv(...args(request));
      download(reply, CSV, 'question-import-errors.csv');
      return csv;
    },
    confirm: async (request: FastifyRequest<Import>) => svc.confirm(...args(request)),
    cancel: async (request: FastifyRequest<Import>) => svc.cancel(...args(request)),
  };
}
export type QuestionBulkController = ReturnType<typeof createQuestionBulkController>;
