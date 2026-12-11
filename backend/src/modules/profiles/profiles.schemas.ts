import {
  BulkMoveSectionRequestSchema,
  COMMON_ERRORS,
  MemberParamsSchema,
  MoveSectionRequestSchema,
  MoveSectionResponseSchema,
  OfferingParticipantParamsSchema,
  OwnProfileFullSchema,
  ProfileCardSchema,
  ProfileSchema,
  UpdateProfileDetailsRequestSchema,
  UpdateProfileRequestSchema,
} from '../../contracts';

const tags = ['profiles'];

export const getProfileRouteSchema = {
  tags,
  summary: "A member's profile (institution admin). profileType is a label and grants nothing",
  params: MemberParamsSchema,
  response: { 200: ProfileSchema, ...COMMON_ERRORS },
};

export const updateProfileRouteSchema = {
  tags,
  summary: 'Create or change a member profile (null clears a field); audited',
  params: MemberParamsSchema,
  body: UpdateProfileRequestSchema,
  response: { 200: ProfileSchema, ...COMMON_ERRORS },
};

export const ownProfileRouteSchema = {
  tags,
  summary: 'My own profile',
  response: { 200: ProfileSchema, ...COMMON_ERRORS },
};

export const moveOneRouteSchema = {
  tags,
  summary: 'Move one student to a section of their own batch; audited',
  params: MemberParamsSchema,
  body: MoveSectionRequestSchema,
  response: { 200: MoveSectionResponseSchema, ...COMMON_ERRORS },
};

export const moveManyRouteSchema = {
  tags,
  summary: 'Move up to 500 students to a section of their own batch; one audit entry per student',
  body: BulkMoveSectionRequestSchema,
  response: { 200: MoveSectionResponseSchema, ...COMMON_ERRORS },
};

export const ownProfileFullRouteSchema = {
  tags,
  summary:
    'My whole profile: the identity the college set, the details I wrote, and how complete it is',
  response: { 200: OwnProfileFullSchema, ...COMMON_ERRORS },
};

export const updateOwnDetailsRouteSchema = {
  tags,
  summary: 'Change my own optional profile details (null clears a field); audited by field name',
  body: UpdateProfileDetailsRequestSchema,
  response: { 200: OwnProfileFullSchema, ...COMMON_ERRORS },
};

export const memberCardRouteSchema = {
  tags,
  summary: "A member's profile card (institution administrator); every view is audited",
  params: MemberParamsSchema,
  response: { 200: ProfileCardSchema, ...COMMON_ERRORS },
};

export const participantCardRouteSchema = {
  tags,
  summary:
    "A learner's profile card for the instructors and assistants of the class; every view is audited",
  params: OfferingParticipantParamsSchema,
  response: { 200: ProfileCardSchema, ...COMMON_ERRORS },
};
