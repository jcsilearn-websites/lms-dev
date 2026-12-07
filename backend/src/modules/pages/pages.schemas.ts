import { COMMON_ERRORS, ItemPageSchema, OfferingItemParamsSchema } from '../../contracts';

export const itemPageRouteSchema = {
  tags: ['content'],
  summary:
    'The item page in one answer: the item, my progress and the data of its view (assignment, quiz or video)',
  params: OfferingItemParamsSchema,
  response: { 200: ItemPageSchema, ...COMMON_ERRORS },
};
