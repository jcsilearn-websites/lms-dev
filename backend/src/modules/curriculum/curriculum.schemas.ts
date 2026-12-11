import { CareerPathSchema, CurriculumViewSchema, ErrorResponseSchema } from '../../contracts';

const errors = { 401: ErrorResponseSchema, 403: ErrorResponseSchema };

export const myPathSchema = {
  tags: ['curriculum'],
  response: { 200: CareerPathSchema, ...errors },
};
export const viewSchema = {
  tags: ['curriculum'],
  response: { 200: CurriculumViewSchema, ...errors },
};
