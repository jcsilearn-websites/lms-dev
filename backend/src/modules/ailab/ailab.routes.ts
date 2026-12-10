import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { rejectUnstorableText } from '../../core/unstorable-text';
import type { AilabController } from './ailab.controller';
import * as s from './ailab.schemas';

// Every route needs a permission AND (in the service) the college's switch `ailab.enabled`. A route that calls the model also has the
// strict tier (per address, shared store) and the per-member burst limit of the gateway. The college's caps are a daily budget.
const use = { permission: 'ailab.use' } as const;
const manage = { permission: 'ailab.manage' } as const;
const calls = {
  permission: 'ailab.use',
  strictRateLimit: { max: 600, windowMs: 60_000 },
} as const;

export function createAilabRoutes(deps: {
  ailabController: AilabController;
}): FastifyPluginAsyncTypebox {
  const { ailabController: c } = deps;
  return async (app) => {
    app.addHook('preValidation', rejectUnstorableText);
    app.get('/ailab/status', { config: use, schema: s.statusSchema }, c.status);
    app.get('/ailab/settings', { config: manage, schema: s.getSettingsSchema }, c.getSettings);
    app.patch(
      '/ailab/settings',
      { config: manage, schema: s.patchSettingsSchema },
      c.patchSettings,
    );

    app.get('/ailab/rag/corpora', { config: use, schema: s.listCorporaSchema }, c.listCorpora);
    app.get(
      '/ailab/rag/corpora/:corpusId',
      { config: use, schema: s.getCorpusSchema },
      c.getCorpus,
    );
    app.post(
      '/ailab/rag/corpora/:corpusId/evaluate',
      { config: use, schema: s.evaluateSchema },
      c.evaluate,
    );
    app.post('/ailab/rag/corpora/:corpusId/ask', { config: calls, schema: s.askSchema }, c.ask);
    app.get(
      '/ailab/rag/corpora/:corpusId/leaderboard',
      { config: use, schema: s.leaderboardSchema },
      c.leaderboard,
    );
    app.post('/ailab/llm/sample', { config: calls, schema: s.sampleSchema }, c.sample);

    app.get(
      '/ailab/manage/corpora',
      { config: manage, schema: s.listManagedSchema },
      c.listManaged,
    );
    app.get(
      '/ailab/manage/corpora/:corpusId',
      { config: manage, schema: s.detailSchema },
      c.detail,
    );
    app.post(
      '/ailab/manage/corpora',
      { config: manage, schema: s.createCorpusSchema },
      c.createCorpus,
    );
    app.patch(
      '/ailab/manage/corpora/:corpusId',
      { config: manage, schema: s.patchCorpusSchema },
      c.patchCorpus,
    );
    app.post(
      '/ailab/manage/corpora/:corpusId/documents',
      { config: manage, schema: s.addDocumentSchema },
      c.addDocument,
    );
    app.post(
      '/ailab/manage/corpora/:corpusId/documents/upload',
      { config: manage, schema: s.uploadDocumentSchema },
      c.uploadDocument,
    );
    app.patch(
      '/ailab/manage/documents/:documentId',
      { config: manage, schema: s.patchDocumentSchema },
      c.patchDocument,
    );
    app.delete(
      '/ailab/manage/documents/:documentId',
      { config: manage, schema: s.deleteDocumentSchema },
      c.deleteDocument,
    );
    app.post(
      '/ailab/manage/corpora/:corpusId/gold',
      { config: manage, schema: s.addGoldSchema },
      c.addGold,
    );
    app.patch(
      '/ailab/manage/gold/:goldId',
      { config: manage, schema: s.patchGoldSchema },
      c.patchGold,
    );
    app.delete(
      '/ailab/manage/gold/:goldId',
      { config: manage, schema: s.deleteGoldSchema },
      c.deleteGold,
    );
  };
}
