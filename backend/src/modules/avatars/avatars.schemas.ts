import { type Static, Type } from '@sinclair/typebox';
import { ErrorResponseSchema } from '../../contracts';

const tags = ['avatars'];
const errors = { 401: ErrorResponseSchema, 403: ErrorResponseSchema };

export const MyAvatarSchema = Type.Object(
  {
    /** the URL of the photo (it carries the version), or null when there is none */
    url: Type.Union([Type.String(), Type.Null()]),
    version: Type.Union([Type.Integer(), Type.Null()]),
  },
  { additionalProperties: false },
);
export type MyAvatar = Static<typeof MyAvatarSchema>;

export const SetAvatarRequestSchema = Type.Object(
  {
    /** the photo as base64: 256 x 256 WebP, at most 200 KB (270,000 characters of base64) */
    image: Type.String({ minLength: 100, maxLength: 280_000 }),
  },
  { additionalProperties: false },
);
export type SetAvatarRequest = Static<typeof SetAvatarRequestSchema>;

export const getMineSchema = {
  tags,
  summary: "The caller's own photo address",
  response: { 200: MyAvatarSchema, ...errors },
};
export const setMineSchema = {
  tags,
  summary: 'Set the caller photo (WebP, square, at most 200 KB)',
  body: SetAvatarRequestSchema,
  response: { 200: MyAvatarSchema, 400: ErrorResponseSchema, ...errors },
};
export const removeMineSchema = {
  tags,
  summary: 'Remove the caller photo',
  response: { 200: MyAvatarSchema, ...errors },
};
export const readSchema = {
  tags,
  summary: "A person's photo (their own, or a member of the same college)",
  params: Type.Object({ userId: Type.String({ format: 'uuid' }) }),
  querystring: Type.Object({ v: Type.Optional(Type.Integer({ minimum: 1 })) }),
  response: {
    200: Type.String({ format: 'binary' }),
    304: Type.Null(),
    404: ErrorResponseSchema,
    401: ErrorResponseSchema,
    403: ErrorResponseSchema,
  },
};
