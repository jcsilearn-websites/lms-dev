import { type Static, type TSchema, Type } from '@sinclair/typebox';

const Id = Type.String({ format: 'uuid' });
const DateTime = Type.String({ format: 'date-time' });
// Null FIRST: Ajv (coerceTypes) would otherwise coerce a JSON null into "" through the string branch
const Nullable = <T extends TSchema>(t: T) => Type.Union([Type.Null(), t]);

export const PROFILE_TYPES = ['student', 'faculty', 'staff'] as const;
export type ProfileType = (typeof PROFILE_TYPES)[number];
export const ProfileTypeSchema = Type.Union([
  Type.Literal('student'),
  Type.Literal('faculty'),
  Type.Literal('staff'),
]);

/**
 * A member's profile. `profileType` is a LABEL (display, filtering, reports): it grants no permission.
 * Students carry registerNumber / batch / section (the department follows from the batch);
 * faculty and staff carry employeeId / department.
 */
export const ProfileSchema = Type.Object({
  userId: Id,
  profileType: ProfileTypeSchema,
  phone: Nullable(Type.String()),
  designation: Nullable(Type.String()),
  registerNumber: Nullable(Type.String()),
  employeeId: Nullable(Type.String()),
  departmentId: Nullable(Id),
  departmentCode: Nullable(Type.String()),
  /** Students: the program of the batch (derived, not stored on the profile). */
  programId: Nullable(Id),
  programCode: Nullable(Type.String()),
  programName: Nullable(Type.String()),
  batchId: Nullable(Id),
  /** e.g. "2023-2027" */
  batchLabel: Nullable(Type.String()),
  sectionId: Nullable(Id),
  sectionCode: Nullable(Type.String()),
  createdAt: DateTime,
  updatedAt: DateTime,
});
export type ProfileDto = Static<typeof ProfileSchema>;

/**
 * PATCH /members/:userId/profile. Creates the profile when there is none (profileType is then
 * required); otherwise changes the sent fields. `null` clears a field.
 */
export const UpdateProfileRequestSchema = Type.Object({
  profileType: Type.Optional(ProfileTypeSchema),
  /** digits, spaces and hyphens, optional leading + (e.g. "+91 98765 43210") */
  phone: Type.Optional(Nullable(Type.String({ maxLength: 20 }))),
  designation: Type.Optional(Nullable(Type.String({ maxLength: 100 }))),
  registerNumber: Type.Optional(Nullable(Type.String({ maxLength: 40 }))),
  employeeId: Type.Optional(Nullable(Type.String({ maxLength: 40 }))),
  departmentId: Type.Optional(Nullable(Id)),
  batchId: Type.Optional(Nullable(Id)),
  sectionId: Type.Optional(Nullable(Id)),
});

export const MoveSectionRequestSchema = Type.Object({ sectionId: Id });
export const BulkMoveSectionRequestSchema = Type.Object({
  userIds: Type.Array(Id, { minItems: 1, maxItems: 500, uniqueItems: true }),
  sectionId: Id,
});
export const MoveSectionResponseSchema = Type.Object({
  moved: Type.Integer(),
  /** already in that section */
  unchanged: Type.Integer(),
  /** not a student, no profile, not in the section's batch, or not a member of this college */
  skipped: Type.Array(Id),
});

export type MoveSectionResponse = Static<typeof MoveSectionResponseSchema>;
export type UpdateProfileRequest = Static<typeof UpdateProfileRequestSchema>;

// ---- step 18: the optional professional details of a profile, the completeness, and the card staff may see

const Url = Type.String({ maxLength: 260, pattern: '^https://[^\\s]{4,250}$' });
const Short = (max: number) => Type.String({ minLength: 1, maxLength: max });

/** What a member says about themselves, beside the identity the college set. Every field is optional. */
export const ProfileDetailsSchema = Type.Object({
  currentYear: Nullable(Type.Integer({ minimum: 1, maximum: 8 })),
  personalEmail: Nullable(Type.String({ maxLength: 254 })),
  linkedinUrl: Nullable(Url),
  githubUrl: Nullable(Url),
  portfolioUrl: Nullable(Url),
  resumeUrl: Nullable(Url),
  skills: Type.Array(Short(40), { maxItems: 15 }),
  careerGoal: Nullable(Short(200)),
  qualification: Nullable(Short(100)),
  specialisation: Nullable(Short(100)),
  yearsExperience: Nullable(Type.Integer({ minimum: 0, maximum: 60 })),
  officeLocation: Nullable(Short(100)),
  officeHours: Nullable(Short(100)),
  researchInterests: Nullable(Short(300)),
  orcid: Nullable(Type.String({ pattern: '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$' })),
  scholarUrl: Nullable(Url),
  about: Nullable(Short(1000)),
  /** while on (the default), staff above the member see the personal phone and e-mail; other learners never do */
  visibleToStaff: Type.Boolean(),
});
export type ProfileDetailsDto = Static<typeof ProfileDetailsSchema>;

/** PATCH /me/profile/details: any subset; `null` clears; `phone` is the number on the identity profile. */
export const UpdateProfileDetailsRequestSchema = Type.Composite(
  [
    Type.Partial(ProfileDetailsSchema),
    Type.Object({ phone: Type.Optional(Nullable(Type.String({ maxLength: 20 }))) }),
  ],
  { additionalProperties: false },
);
export type UpdateProfileDetailsRequest = Partial<ProfileDetailsDto> & {
  phone?: string | null | undefined;
};

/** How much of a profile is filled: the required fields by name, and the optional ones as a count. */
export const ProfileCompletenessSchema = Type.Object({
  percent: Type.Integer({ minimum: 0, maximum: 100 }),
  requiredMissing: Type.Array(Type.String()),
  optionalMissing: Type.Array(Type.String()),
});
export type ProfileCompleteness = Static<typeof ProfileCompletenessSchema>;

/** GET /me/profile/details: the caller's whole profile. `profile` is null while the college has not set one up. */
export const OwnProfileFullSchema = Type.Object({
  profile: Nullable(ProfileSchema),
  details: ProfileDetailsSchema,
  completeness: ProfileCompletenessSchema,
});
export type OwnProfileFull = Static<typeof OwnProfileFullSchema>;

/**
 * What a viewer above the member sees (GET /members/:userId/profile/card and /offerings/:id/participants/:userId/profile).
 * `phone` and `details.personalEmail` are null when the member switched `visibleToStaff` off.
 */
export const ProfileCardSchema = Type.Object({
  userId: Id,
  displayName: Type.String(),
  email: Type.String(),
  profileType: Nullable(ProfileTypeSchema),
  designation: Nullable(Type.String()),
  registerNumber: Nullable(Type.String()),
  employeeId: Nullable(Type.String()),
  departmentName: Nullable(Type.String()),
  departmentCode: Nullable(Type.String()),
  programName: Nullable(Type.String()),
  batchLabel: Nullable(Type.String()),
  sectionCode: Nullable(Type.String()),
  phone: Nullable(Type.String()),
  details: ProfileDetailsSchema,
  completeness: ProfileCompletenessSchema,
});
export type ProfileCard = Static<typeof ProfileCardSchema>;

export const OfferingParticipantParamsSchema = Type.Object({ id: Id, userId: Id });
