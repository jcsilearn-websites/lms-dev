import type {
  ProfileCard,
  ProfileCompleteness,
  ProfileDetailsDto,
  ProfileType,
  UpdateProfileDetailsRequest,
} from '../../contracts';
import { can, participationsGranting } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import { isUuid, newId } from '../../core/uuid';
import type { Database } from '../../db/client';
import { assertAccess, ParticipantNotFoundError } from '../courses';
import { MemberNotFoundError } from '../memberships';
import {
  InvalidProfileValueError,
  mapProfileDbError,
  NothingToUpdateError,
  ProfileNotFoundError,
  SectionNotFoundError,
} from './profiles.errors';
import type {
  DetailKey,
  DetailValues,
  ProfilesRepository,
  ProfileValues,
  Row,
} from './profiles.repository';
import {
  completenessOf,
  EMPTY_DETAILS,
  type IdentityFields,
  redactFor,
} from './profiles.visibility';

export type { Row } from './profiles.repository';

/** The PATCH body (see contracts/profiles.ts): any subset; `null` clears a field. */
export interface ProfileInput {
  profileType?: ProfileType | undefined;
  phone?: string | null | undefined;
  designation?: string | null | undefined;
  registerNumber?: string | null | undefined;
  employeeId?: string | null | undefined;
  departmentId?: string | null | undefined;
  batchId?: string | null | undefined;
  sectionId?: string | null | undefined;
}

export interface MoveOutcome {
  moved: number;
  unchanged: number;
  skipped: string[];
}

const URL_RE = /^https:\/\/[^\s]{4,280}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ORCID_RE = /^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$/;
/** Control characters other than tab, line feed and carriage return (the last two are checked where one line is required). */
const CONTROL = {
  test(t: string): boolean {
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127) return true;
    }
    return false;
  },
};

/** The details row (camelCase JSON from the repository) as the contract, with the defaults of a member who has saved nothing. */
export function toDetailsDto(r: Row | null): ProfileDetailsDto {
  return r ? ({ ...EMPTY_DETAILS, ...r } as ProfileDetailsDto) : { ...EMPTY_DETAILS };
}

const PHONE = /^\+?[0-9][0-9 -]{5,18}$/;
const KEY = /^[A-Za-z0-9][A-Za-z0-9./_-]{0,39}$/;

export function createProfilesService(deps: {
  db: Pick<Database, 'withTenant'>;
  profilesRepo: ProfilesRepository;
}) {
  const { db, profilesRepo } = deps;

  function tenantFor(
    ctx: RequestContext,
    permission: 'profile.manage' | 'profile.read_own',
  ): string {
    if (!ctx.tenantId || !can(ctx, permission)) throw new ForbiddenError();
    return ctx.tenantId;
  }

  /** Validates and normalizes the sent fields into column values. */
  function toValues(input: ProfileInput): ProfileValues {
    const out: ProfileValues = {};
    const problems: { path: string; message: string }[] = [];
    const text = (
      key: keyof ProfileInput,
      column: keyof ProfileValues,
      ok: (v: string) => boolean,
      message: string,
    ) => {
      const v = input[key];
      if (v === undefined) return;
      if (v === null) {
        out[column] = null;
        return;
      }
      const t = String(v).trim().replace(/\s+/g, ' ');
      if (t.length === 0 || !ok(t)) problems.push({ path: key, message });
      else out[column] = t;
    };
    const id = (key: keyof ProfileInput, column: keyof ProfileValues) => {
      const v = input[key];
      if (v === undefined) return;
      if (v !== null && !isUuid(String(v))) problems.push({ path: key, message: 'must be an id' });
      else out[column] = v as string | null;
    };
    if (input.profileType !== undefined) out.profile_type = input.profileType;
    text(
      'phone',
      'phone',
      (v) => PHONE.test(v),
      'use digits, spaces and hyphens, with an optional leading +',
    );
    text('designation', 'designation', (v) => v.length <= 100, 'must be at most 100 characters');
    text(
      'registerNumber',
      'register_number',
      (v) => KEY.test(v),
      'letters, digits and . / _ - only',
    );
    text('employeeId', 'employee_id', (v) => KEY.test(v), 'letters, digits and . / _ - only');
    id('departmentId', 'department_id');
    id('batchId', 'batch_id');
    id('sectionId', 'section_id');

    // a clearly inconsistent request is refused here with a helpful message; the database enforces it too
    const type = input.profileType;
    if (type === 'student' && out.employee_id) {
      problems.push({
        path: 'employeeId',
        message: 'students have a registerNumber, not an employeeId',
      });
    }
    if (type !== undefined && type !== 'student') {
      for (const [k, c] of [
        ['registerNumber', 'register_number'],
        ['batchId', 'batch_id'],
        ['sectionId', 'section_id'],
      ] as const) {
        if (out[c]) problems.push({ path: k, message: 'only students have this' });
      }
    }
    if (problems.length > 0) throw new InvalidProfileValueError(problems);
    if (Object.keys(out).length === 0) throw new NothingToUpdateError();
    return out;
  }

  /** Validates and normalizes the sent details into column values; the same rules as the CHECKs of migration 0106, with readable messages. */
  function toDetailValues(input: UpdateProfileDetailsRequest): {
    values: DetailValues;
    phone: { value: string | null } | null;
  } {
    const values: DetailValues = {};
    const problems: { path: string; message: string }[] = [];
    const clean = (v: string) => v.trim().replace(/[ \t]+/g, ' ');
    const text = (key: DetailKey, max: number, multiline = false) => {
      const v = input[key as keyof UpdateProfileDetailsRequest] as string | null | undefined;
      if (v === undefined) return;
      const t = v === null ? '' : multiline ? v.trim() : clean(v);
      if (t === '') values[key] = null;
      else if (t.length > max) problems.push({ path: key, message: `at most ${max} characters` });
      else if (CONTROL.test(t) || (!multiline && /[\r\n]/.test(t)))
        problems.push({ path: key, message: 'contains characters that are not allowed' });
      else values[key] = t;
    };
    const url = (key: DetailKey) => {
      const v = input[key as keyof UpdateProfileDetailsRequest] as string | null | undefined;
      if (v === undefined) return;
      const t = v === null ? '' : v.trim();
      if (t === '') values[key] = null;
      else if (!URL_RE.test(t))
        problems.push({ path: key, message: 'give a full link starting with https://' });
      else values[key] = t;
    };
    const int = (key: DetailKey, lo: number, hi: number) => {
      const v = input[key as keyof UpdateProfileDetailsRequest] as number | null | undefined;
      if (v === undefined) return;
      if (v === null) values[key] = null;
      else if (!Number.isInteger(v) || v < lo || v > hi)
        problems.push({ path: key, message: `a whole number from ${lo} to ${hi}` });
      else values[key] = v;
    };
    int('currentYear', 1, 8);
    int('yearsExperience', 0, 60);
    text('careerGoal', 200);
    text('qualification', 100);
    text('specialisation', 100);
    text('officeLocation', 100);
    text('officeHours', 100);
    text('researchInterests', 300);
    text('about', 1000, true);
    for (const k of [
      'linkedinUrl',
      'githubUrl',
      'portfolioUrl',
      'resumeUrl',
      'scholarUrl',
    ] as const)
      url(k);
    if (input.personalEmail !== undefined) {
      const t = input.personalEmail === null ? '' : input.personalEmail.trim();
      if (t === '') values.personalEmail = null;
      else if (t.length > 254 || !EMAIL_RE.test(t))
        problems.push({ path: 'personalEmail', message: 'give an e-mail address' });
      else values.personalEmail = t;
    }
    if (input.orcid !== undefined) {
      const t = input.orcid === null ? '' : input.orcid.trim().toUpperCase();
      if (t === '') values.orcid = null;
      else if (!ORCID_RE.test(t))
        problems.push({ path: 'orcid', message: 'like 0000-0002-1825-0097' });
      else values.orcid = t;
    }
    if (input.skills !== undefined) {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const raw of input.skills) {
        const t = clean(raw);
        if (t === '') continue;
        if (t.length > 40 || CONTROL.test(t)) {
          problems.push({ path: 'skills', message: 'each skill is at most 40 characters' });
          break;
        }
        if (!seen.has(t.toLowerCase())) {
          seen.add(t.toLowerCase());
          out.push(t);
        }
      }
      if (out.length > 15) problems.push({ path: 'skills', message: 'at most 15 skills' });
      else values.skills = out;
    }
    if (input.visibleToStaff !== undefined) values.visibleToStaff = input.visibleToStaff;
    let phone: { value: string | null } | null = null;
    if (input.phone !== undefined) {
      const t = input.phone === null ? '' : clean(input.phone);
      if (t === '') phone = { value: null };
      else if (!PHONE.test(t))
        problems.push({
          path: 'phone',
          message: 'use digits, spaces and hyphens, with an optional leading +',
        });
      else phone = { value: t };
    }
    if (problems.length > 0) throw new InvalidProfileValueError(problems);
    if (Object.keys(values).length === 0 && phone === null) throw new NothingToUpdateError();
    return { values, phone };
  }

  /** The card the API sends: the row of the repository, redacted for staff, with its completeness. */
  function toCard(row: Row): ProfileCard {
    const details = toDetailsDto(row.details as Row | null);
    const identity: IdentityFields = {
      profileType: (row.profileType as ProfileType | null) ?? null,
      registerNumber: (row.registerNumber as string | null) ?? null,
      employeeId: (row.employeeId as string | null) ?? null,
      designation: (row.designation as string | null) ?? null,
      departmentId: (row.departmentId as string | null) ?? null,
      batchId: (row.batchId as string | null) ?? null,
      sectionId: (row.sectionId as string | null) ?? null,
    };
    const completeness = completenessOf(identity, details);
    const str = (k: string) => (row[k] as string | null | undefined) ?? null;
    return redactFor('staff', {
      userId: row.userId as string,
      displayName: row.displayName as string,
      email: row.email as string,
      profileType: identity.profileType,
      designation: identity.designation,
      registerNumber: identity.registerNumber,
      employeeId: identity.employeeId,
      departmentName: str('departmentName'),
      departmentCode: str('departmentCode'),
      programName: str('programName'),
      batchLabel: str('batchLabel'),
      sectionCode: str('sectionCode'),
      phone: str('phone'),
      details,
      completeness,
    });
  }

  async function guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      throw mapProfileDbError(err) ?? err;
    }
  }

  async function move(
    ctx: RequestContext,
    userIds: string[],
    sectionId: string,
  ): Promise<MoveOutcome> {
    const tenantId = tenantFor(ctx, 'profile.manage');
    const r = await guarded(() =>
      db.withTenant(tenantId, (tx) =>
        profilesRepo.moveToSection(tx, tenantId, userIds, sectionId, ctx.userId),
      ),
    );
    if (!r.targetFound) throw new SectionNotFoundError();
    const done = new Set([...r.movedIds, ...r.unchangedIds]);
    return {
      moved: r.movedIds.length,
      unchanged: r.unchangedIds.length,
      skipped: userIds.filter((u) => !done.has(u)),
    };
  }

  const fullOf = (r: { profile: Row | null; details: Row | null }) => {
    const details = toDetailsDto(r.details);
    const p = r.profile;
    const identity: IdentityFields | null = p
      ? {
          profileType: p.profile_type as ProfileType,
          registerNumber: (p.register_number as string | null) ?? null,
          employeeId: (p.employee_id as string | null) ?? null,
          designation: (p.designation as string | null) ?? null,
          departmentId: (p.department_id as string | null) ?? null,
          batchId: (p.batch_id as string | null) ?? null,
          sectionId: (p.section_id as string | null) ?? null,
        }
      : null;
    return { profile: p, details, completeness: completenessOf(identity, details) };
  };

  return {
    /** GET /members/:userId/profile (institution admin). */
    async get(ctx: RequestContext, userId: string): Promise<Row> {
      const tenantId = tenantFor(ctx, 'profile.manage');
      const r = await db.withTenant(tenantId, (tx) => profilesRepo.find(tx, tenantId, userId));
      if (!r.memberFound) throw new MemberNotFoundError();
      if (!r.profile) throw new ProfileNotFoundError();
      return r.profile;
    },

    /** GET /me/profile: the caller's own profile. */
    async getOwn(ctx: RequestContext): Promise<Row> {
      const tenantId = tenantFor(ctx, 'profile.read_own');
      const r = await db.withTenant(tenantId, (tx) => profilesRepo.find(tx, tenantId, ctx.userId));
      if (!r.profile) throw new ProfileNotFoundError();
      return r.profile;
    },

    /** GET /me/profile/details: the caller's whole profile, the details they wrote and how complete it is. */
    async getOwnFull(ctx: RequestContext): Promise<{
      profile: Row | null;
      details: ProfileDetailsDto;
      completeness: ProfileCompleteness;
    }> {
      const tenantId = tenantFor(ctx, 'profile.read_own');
      const r = await db.withTenant(tenantId, (tx) =>
        profilesRepo.findOwnFull(tx, tenantId, ctx.userId),
      );
      return fullOf(r);
    },

    /** PATCH /me/profile/details: the member writes their own optional details (and phone); audited by field name only. */
    async updateOwnDetails(ctx: RequestContext, input: UpdateProfileDetailsRequest) {
      const tenantId = tenantFor(ctx, 'profile.read_own');
      const { values, phone } = toDetailValues(input);
      const r = await guarded(() =>
        db.withTenant(tenantId, async (tx) => {
          const w = await profilesRepo.saveOwnDetails(tx, tenantId, ctx.userId, values, phone, {
            id: newId(),
            actorUserId: ctx.userId,
          });
          if (!w.memberFound) throw new MemberNotFoundError();
          // a phone number belongs to the identity profile, which the college sets up: without one there is nowhere to put it
          if (phone && !w.profileFound) throw new ProfileNotFoundError();
          return profilesRepo.findOwnFull(tx, tenantId, ctx.userId);
        }),
      );
      return fullOf(r);
    },

    /** GET /members/:userId/profile/card (institution administrators): the card of any member; audited. */
    async memberCard(ctx: RequestContext, userId: string): Promise<ProfileCard> {
      const tenantId = tenantFor(ctx, 'profile.manage');
      const row = await db.withTenant(tenantId, (tx) =>
        profilesRepo.memberCard(tx, tenantId, userId, ctx.userId),
      );
      if (!row) throw new MemberNotFoundError();
      return toCard(row);
    },

    /** GET /offerings/:id/participants/:userId/profile: the card of a learner of THIS offering for its instructors and assistants (and administrators); audited. */
    async participantCard(
      ctx: RequestContext,
      offeringId: string,
      userId: string,
    ): Promise<ProfileCard> {
      if (!ctx.tenantId) throw new ForbiddenError();
      const a = {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        offeringId,
        viewAll: can(ctx, 'course.read'),
        accountAllowed: can(ctx, 'profile.manage'),
        allowedBy: participationsGranting('profile.read_participant'),
      };
      const r = await db.withTenant(a.tenantId, (tx) =>
        profilesRepo.participantCard(tx, a, userId),
      );
      assertAccess(r.acc);
      if (!r.row) throw new ParticipantNotFoundError();
      return toCard(r.row);
    },

    /** PATCH /members/:userId/profile: creates the profile or changes the sent fields (audited). */
    async update(ctx: RequestContext, userId: string, input: ProfileInput): Promise<Row> {
      const tenantId = tenantFor(ctx, 'profile.manage');
      const values = toValues(input);
      const r = await guarded(() =>
        db.withTenant(tenantId, (tx) =>
          profilesRepo.upsert(tx, tenantId, userId, newId(), values, {
            id: newId(),
            actorUserId: ctx.userId,
          }),
        ),
      );
      if (!r.memberFound || !r.profile) throw new MemberNotFoundError();
      return r.profile;
    },

    /** POST /members/:userId/profile/section: one student to a section of their own batch. */
    async moveOne(ctx: RequestContext, userId: string, sectionId: string): Promise<MoveOutcome> {
      return move(ctx, [userId], sectionId);
    },

    /** POST /sections/move: up to 500 students at once; the others are reported as skipped. */
    moveMany: move,
  };
}
export type ProfilesService = ReturnType<typeof createProfilesService>;
