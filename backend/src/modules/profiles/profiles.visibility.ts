import type {
  ProfileCard,
  ProfileCompleteness,
  ProfileDetailsDto,
  ProfileType,
} from '../../contracts';

// THE one place that decides what of a profile a viewer sees and how complete it is. Pure, no database: the repository reads the
// columns, this decides. A profile type is a LABEL: it only chooses which fields are "required" for completeness; it never
// grants or denies access to anything.

export type Viewer = 'self' | 'staff';

export const EMPTY_DETAILS: ProfileDetailsDto = {
  currentYear: null,
  personalEmail: null,
  linkedinUrl: null,
  githubUrl: null,
  portfolioUrl: null,
  resumeUrl: null,
  skills: [],
  careerGoal: null,
  qualification: null,
  specialisation: null,
  yearsExperience: null,
  officeLocation: null,
  officeHours: null,
  researchInterests: null,
  orcid: null,
  scholarUrl: null,
  about: null,
  visibleToStaff: true,
};

/** The identity fields completeness looks at (a subset of the identity profile). */
export interface IdentityFields {
  profileType: ProfileType | null;
  registerNumber: string | null;
  employeeId: string | null;
  designation: string | null;
  departmentId?: string | null;
  departmentName?: string | null;
  batchId?: string | null;
  batchLabel?: string | null;
  sectionId?: string | null;
  sectionCode?: string | null;
}

const filled = (v: unknown): boolean =>
  Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== '';

/** Required fields by profile type (named in the words of the form) and the optional ones that make a profile useful. */
export function completenessOf(
  id: IdentityFields | null,
  details: ProfileDetailsDto,
): ProfileCompleteness {
  const type = id?.profileType ?? null;
  const dept = filled(id?.departmentId) || filled(id?.departmentName);
  const required: [string, boolean][] =
    type === 'student'
      ? [
          ['Register number', filled(id?.registerNumber)],
          ['Department', dept],
          ['Batch', filled(id?.batchId) || filled(id?.batchLabel)],
          ['Section', filled(id?.sectionId) || filled(id?.sectionCode)],
        ]
      : type === null
        ? [['Profile set up by the college', false]]
        : [
            ['Employee ID', filled(id?.employeeId)],
            ['Designation', filled(id?.designation)],
            ['Department', dept],
          ];
  const optional: [string, boolean][] =
    type === 'student'
      ? [
          ['Current year', filled(details.currentYear)],
          ['LinkedIn', filled(details.linkedinUrl)],
          ['GitHub', filled(details.githubUrl)],
          ['Skills', filled(details.skills)],
          ['Career goal', filled(details.careerGoal)],
          ['About', filled(details.about)],
        ]
      : type === null
        ? []
        : [
            ['Highest qualification', filled(details.qualification)],
            ['Specialisation', filled(details.specialisation)],
            ['Years of experience', filled(details.yearsExperience)],
            ['Office hours', filled(details.officeHours)],
            ['Research interests', filled(details.researchInterests)],
            ['About', filled(details.about)],
          ];
  const all = [...required, ...optional];
  const done = all.filter(([, ok]) => ok).length;
  return {
    percent: all.length === 0 ? 0 : Math.round((100 * done) / all.length),
    requiredMissing: required.filter(([, ok]) => !ok).map(([n]) => n),
    optionalMissing: optional.filter(([, ok]) => !ok).map(([n]) => n),
  };
}

/**
 * What the viewer is shown. The owner sees everything. Staff (the institution administrator, or an instructor or assistant of an
 * offering the member learns in; that access check is made before this is called) see the identity and the professional details; the
 * personal phone and personal e-mail only while the owner leaves `visibleToStaff` on. Another learner is never a viewer here.
 */
export function redactFor<T extends { phone: string | null; details: ProfileDetailsDto }>(
  viewer: Viewer,
  card: T,
): T {
  if (viewer === 'self' || card.details.visibleToStaff) return card;
  return { ...card, phone: null, details: { ...card.details, personalEmail: null } };
}

export type { ProfileCard };
