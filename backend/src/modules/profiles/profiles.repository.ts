import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../db/client';
import { auditInsertFrom } from '../audit';
import { type AccessRow, type AccessSpec, accessCte } from '../courses';

// SQL only. Every function receives the transaction from the service and sends ONE statement (data-
// modifying CTEs: lock + change + audit entry). Rows come back as JSON with snake_case column names.

export type Row = Record<string, unknown>;

export interface AuditStamp {
  id: string;
  actorUserId: string;
}

/** Profile columns a PATCH may set, keyed by column name (only the keys present are written). */
export type ProfileValues = Partial<
  Record<
    | 'profile_type'
    | 'phone'
    | 'designation'
    | 'register_number'
    | 'employee_id'
    | 'department_id'
    | 'batch_id'
    | 'section_id',
    string | null
  >
>;

const raw = (s: string) => sql.raw(s);
const newAuditId = () => sql`lms.uuid_v7()`;
const pgTextArray = (v: string[]) =>
  `{${v.map((x) => `"${x.replace(/[\\"]/g, '\\$&')}"`).join(',')}}`;

const PROFILE_COLS =
  'id, tenant_id, membership_id, profile_type, phone, designation, register_number, employee_id, batch_id, section_id, department_id, created_at, updated_at';
const PROFILE_COLS_X = PROFILE_COLS.split(', ')
  .map((c) => `x.${c}`)
  .join(', ');

/** The display shape: the profile with the codes of its department / program / batch / section (the program is derived through the batch). */
const displayFrom = (profile: SQL, userId: SQL) => sql`
  SELECT ${userId} AS user_id, p.profile_type, p.phone, p.designation, p.register_number, p.employee_id,
         p.department_id, d.code AS department_code, pr.id AS program_id, pr.code AS program_code, pr.name AS program_name, p.batch_id,
         b.admission_year, b.graduation_year, p.section_id, s.code AS section_code,
         p.created_at, p.updated_at
    FROM ${profile} p
    LEFT JOIN lms.departments d ON d.tenant_id = p.tenant_id AND d.id = p.department_id
    LEFT JOIN lms.batches b ON b.tenant_id = p.tenant_id AND b.id = p.batch_id
    LEFT JOIN lms.programs pr ON pr.tenant_id = b.tenant_id AND pr.id = b.program_id
    LEFT JOIN lms.sections s ON s.tenant_id = p.tenant_id AND s.id = p.section_id`;

/** The detail columns a member may write, by the key of the API and the column. */
export const DETAIL_COLUMNS = {
  currentYear: 'current_year',
  personalEmail: 'personal_email',
  linkedinUrl: 'linkedin_url',
  githubUrl: 'github_url',
  portfolioUrl: 'portfolio_url',
  resumeUrl: 'resume_url',
  skills: 'skills',
  careerGoal: 'career_goal',
  qualification: 'qualification',
  specialisation: 'specialisation',
  yearsExperience: 'years_experience',
  officeLocation: 'office_location',
  officeHours: 'office_hours',
  researchInterests: 'research_interests',
  orcid: 'orcid',
  scholarUrl: 'scholar_url',
  about: 'about',
  visibleToStaff: 'visible_to_staff',
} as const;
export type DetailKey = keyof typeof DETAIL_COLUMNS;
export type DetailValues = Partial<Record<DetailKey, string | number | boolean | string[] | null>>;

const detailsJson = (d: SQL) => sql`jsonb_build_object(
  'currentYear', ${d}.current_year, 'personalEmail', ${d}.personal_email, 'linkedinUrl', ${d}.linkedin_url,
  'githubUrl', ${d}.github_url, 'portfolioUrl', ${d}.portfolio_url, 'resumeUrl', ${d}.resume_url,
  'skills', to_jsonb(${d}.skills), 'careerGoal', ${d}.career_goal, 'qualification', ${d}.qualification,
  'specialisation', ${d}.specialisation, 'yearsExperience', ${d}.years_experience, 'officeLocation', ${d}.office_location,
  'officeHours', ${d}.office_hours, 'researchInterests', ${d}.research_interests, 'orcid', ${d}.orcid,
  'scholarUrl', ${d}.scholar_url, 'about', ${d}.about, 'visibleToStaff', ${d}.visible_to_staff)`;

/** The card of one member as staff see it: identity (through the identity view), the profile, the department's name, the details. */
const cardJson = sql`jsonb_build_object(
  'userId', tgt.user_id, 'displayName', u.display_name, 'email', u.email,
  'profileType', p.profile_type, 'designation', p.designation, 'registerNumber', p.register_number, 'employeeId', p.employee_id,
  'departmentId', p.department_id, 'departmentName', d.name, 'departmentCode', d.code,
  'programName', pr.name, 'batchId', p.batch_id, 'batchLabel', CASE WHEN b.id IS NULL THEN NULL ELSE b.admission_year || '-' || b.graduation_year END,
  'sectionId', p.section_id, 'sectionCode', s.code, 'phone', p.phone,
  'details', coalesce(${detailsJson(sql`pd`)}, '{}'::jsonb))`;
const cardFrom = sql`
  FROM tgt
  JOIN lms.member_identity u ON u.tenant_id = tgt.tenant_id AND u.membership_id = tgt.membership_id
  LEFT JOIN lms.member_profiles p ON p.tenant_id = tgt.tenant_id AND p.membership_id = tgt.membership_id
  LEFT JOIN lms.member_profile_details pd ON pd.tenant_id = tgt.tenant_id AND pd.membership_id = tgt.membership_id
  LEFT JOIN lms.departments d ON d.tenant_id = p.tenant_id AND d.id = p.department_id
  LEFT JOIN lms.batches b ON b.tenant_id = p.tenant_id AND b.id = p.batch_id
  LEFT JOIN lms.programs pr ON pr.tenant_id = b.tenant_id AND pr.id = b.program_id
  LEFT JOIN lms.sections s ON s.tenant_id = p.tenant_id AND s.id = p.section_id`;

export interface MoveResult {
  targetFound: boolean;
  movedIds: string[];
  unchangedIds: string[];
}

export function createProfilesRepository() {
  return {
    /** The member's profile (display shape) and whether the member exists, in ONE statement. */
    async find(
      tx: Executor,
      tenantId: string,
      userId: string,
    ): Promise<{ memberFound: boolean; profile: Row | null }> {
      const res = await tx.execute(sql`
        SELECT EXISTS (SELECT 1 FROM lms.tenant_memberships m
                        WHERE m.tenant_id = ${tenantId}::uuid AND m.user_id = ${userId}::uuid) AS member_found,
               (SELECT to_jsonb(r) FROM (
                  ${displayFrom(
                    sql`(SELECT p.* FROM lms.member_profiles p JOIN lms.tenant_memberships m
                           ON m.tenant_id = p.tenant_id AND m.id = p.membership_id
                          WHERE p.tenant_id = ${tenantId}::uuid AND m.user_id = ${userId}::uuid)`,
                    sql`${userId}::uuid`,
                  )}
                ) r) AS row`);
      const r = res.rows[0];
      return { memberFound: r?.member_found === true, profile: (r?.row as Row | null) ?? null };
    },

    /**
     * Creates the profile when the member has none, otherwise changes the given columns: one statement.
     * `profile_type` must be among the values when it is a creation (NOT NULL otherwise: 23502).
     */
    async upsert(
      tx: Executor,
      tenantId: string,
      userId: string,
      newId: string,
      values: ProfileValues,
      audit: AuditStamp,
    ): Promise<{ memberFound: boolean; profile: Row | null }> {
      const set = sql.join(
        Object.entries(values).map(
          ([c, v]) => sql`${raw(c)} = ${c === 'profile_type' ? sql`${v}::lms.profile_type` : v}`,
        ),
        sql`, `,
      );
      const v = (c: keyof ProfileValues) => values[c] ?? null;
      const created = auditInsertFrom(
        {
          id: audit.id,
          tenantId,
          actorUserId: audit.actorUserId,
          action: 'profile.created',
          targetType: 'profile',
        },
        {
          from: sql`ins`,
          targetId: sql`ins.id::text`,
          metadata: sql`jsonb_build_object('userId', ${userId}::text, 'after', to_jsonb(ins))`,
        },
      );
      const updated = auditInsertFrom(
        {
          id: audit.id,
          tenantId,
          actorUserId: audit.actorUserId,
          action: 'profile.updated',
          targetType: 'profile',
        },
        {
          from: sql`old JOIN upd ON upd.id = old.id`,
          targetId: sql`old.id::text`,
          metadata: sql`jsonb_build_object('userId', ${userId}::text, 'before', to_jsonb(old), 'after', to_jsonb(upd))`,
        },
      );
      const res = await tx.execute(sql`
        WITH m AS (
          SELECT id FROM lms.tenant_memberships WHERE tenant_id = ${tenantId}::uuid AND user_id = ${userId}::uuid
        ), old AS (
          SELECT p.* FROM lms.member_profiles p JOIN m ON p.membership_id = m.id
           WHERE p.tenant_id = ${tenantId}::uuid FOR UPDATE OF p
        ), upd AS (
          UPDATE lms.member_profiles x SET ${set}, updated_at = now() FROM old
           WHERE x.id = old.id RETURNING ${raw(PROFILE_COLS_X)}
        ), ins AS (
          INSERT INTO lms.member_profiles
            (id, tenant_id, membership_id, profile_type, phone, designation, register_number, employee_id,
             department_id, batch_id, section_id)
          SELECT ${newId}::uuid, ${tenantId}::uuid, m.id, ${v('profile_type')}::lms.profile_type,
                 ${v('phone')}::text, ${v('designation')}::text, ${v('register_number')}::text,
                 ${v('employee_id')}::text, ${v('department_id')}::uuid, ${v('batch_id')}::uuid,
                 ${v('section_id')}::uuid
            FROM m WHERE NOT EXISTS (SELECT 1 FROM old)
          RETURNING ${raw(PROFILE_COLS)}
        ), aud_c AS (${created}), aud_u AS (${updated})
        SELECT EXISTS (SELECT 1 FROM m) AS member_found,
               (SELECT to_jsonb(r) FROM (
                  ${displayFrom(sql`(SELECT * FROM upd UNION ALL SELECT * FROM ins)`, sql`${userId}::uuid`)}
                ) r) AS row`);
      const r = res.rows[0];
      return { memberFound: r?.member_found === true, profile: (r?.row as Row | null) ?? null };
    },

    /**
     * Moves STUDENTS to a section of THEIR OWN batch, in one statement, and audits every move (one entry
     * per student, before/after). Anyone who is not a student of that batch is left alone.
     */
    /** The caller's own profile and details: ONE statement. */
    async findOwnFull(
      tx: Executor,
      tenantId: string,
      userId: string,
    ): Promise<{ profile: Row | null; details: Row | null }> {
      const res = await tx.execute(sql`
        WITH m AS (SELECT id FROM lms.tenant_memberships WHERE tenant_id = ${tenantId}::uuid AND user_id = ${userId}::uuid)
        SELECT (SELECT to_jsonb(r) FROM (
                  ${displayFrom(
                    sql`(SELECT p.* FROM lms.member_profiles p JOIN m ON m.id = p.membership_id WHERE p.tenant_id = ${tenantId}::uuid)`,
                    sql`${userId}::uuid`,
                  )}
                ) r) AS profile,
               (SELECT ${detailsJson(sql`d`)} FROM lms.member_profile_details d JOIN m ON m.id = d.membership_id
                 WHERE d.tenant_id = ${tenantId}::uuid) AS details`);
      const r = res.rows[0];
      return {
        profile: (r?.profile as Row | null) ?? null,
        details: (r?.details as Row | null) ?? null,
      };
    },

    /**
     * Writes the sent detail columns (creating the row on first save) and, when `phone` is sent, the phone of the identity profile,
     * with ONE audit entry that names the fields but never their values. One statement.
     */
    async saveOwnDetails(
      tx: Executor,
      tenantId: string,
      userId: string,
      values: DetailValues,
      phone: { value: string | null } | null,
      audit: AuditStamp,
    ): Promise<{ memberFound: boolean; profileFound: boolean }> {
      const entries = Object.entries(values) as [DetailKey, DetailValues[DetailKey]][];
      const cols = entries.map(([k]) => raw(DETAIL_COLUMNS[k]));
      const vals = entries.map(([k, v]) =>
        k === 'skills'
          ? sql`${pgTextArray(v as string[])}::text[]`
          : k === 'currentYear' || k === 'yearsExperience'
            ? sql`${v}::smallint`
            : k === 'visibleToStaff'
              ? sql`${v}::boolean`
              : sql`${v}::text`,
      );
      const upsertDetails =
        entries.length === 0
          ? sql`SELECT 1 WHERE false`
          : sql`INSERT INTO lms.member_profile_details (tenant_id, membership_id, ${sql.join(cols, sql`, `)})
                SELECT ${tenantId}::uuid, m.id, ${sql.join(vals, sql`, `)} FROM m
                ON CONFLICT (tenant_id, membership_id) DO UPDATE
                  SET ${sql.join(
                    cols.map((c) => sql`${c} = EXCLUDED.${c}`),
                    sql`, `,
                  )}, updated_at = now()
                RETURNING 1`;
      const fields = [...entries.map(([k]) => k), ...(phone ? ['phone'] : [])];
      const res = await tx.execute(sql`
        WITH m AS (
          SELECT id FROM lms.tenant_memberships WHERE tenant_id = ${tenantId}::uuid AND user_id = ${userId}::uuid
        ), det AS (${upsertDetails}),
        ph AS (
          UPDATE lms.member_profiles p SET phone = ${phone?.value ?? null}, updated_at = now() FROM m
           WHERE ${phone !== null}::boolean AND p.tenant_id = ${tenantId}::uuid AND p.membership_id = m.id
          RETURNING p.id
        ), aud AS (${auditInsertFrom(
          {
            id: audit.id,
            tenantId,
            actorUserId: audit.actorUserId,
            action: 'profile.details_updated',
            targetType: 'profile',
          },
          {
            from: sql`m`,
            targetId: sql`m.id::text`,
            metadata: sql`jsonb_build_object('userId', ${userId}::text, 'fields', ${JSON.stringify(fields)}::jsonb)`,
          },
        )})
        SELECT EXISTS (SELECT 1 FROM m) AS member_found, EXISTS (SELECT 1 FROM ph) AS profile_found`);
      const r = res.rows[0];
      return { memberFound: r?.member_found === true, profileFound: r?.profile_found === true };
    },

    /** A member's card for an institution administrator, audited in the same statement (not when they look at their own). */
    async memberCard(
      tx: Executor,
      tenantId: string,
      userId: string,
      actorUserId: string,
    ): Promise<Row | null> {
      const res = await tx.execute(sql`
        WITH tgt AS (
          SELECT m.tenant_id, m.id AS membership_id, m.user_id FROM lms.tenant_memberships m
           WHERE m.tenant_id = ${tenantId}::uuid AND m.user_id = ${userId}::uuid
        ), aud AS (${auditInsertFrom(
          {
            id: newAuditId(),
            tenantId,
            actorUserId,
            action: 'profile.viewed',
            targetType: 'profile',
          },
          {
            from: sql`(SELECT * FROM tgt WHERE tgt.user_id <> ${actorUserId}::uuid) tgt`,
            targetId: sql`tgt.membership_id::text`,
            metadata: sql`jsonb_build_object('userId', tgt.user_id::text, 'via', 'members')`,
          },
        )})
        SELECT ${cardJson} AS row ${cardFrom}`);
      return (res.rows[0]?.row as Row | null) ?? null;
    },

    /**
     * The card of a LEARNER of the offering for whoever may see it there (the access CTE decides in the same statement; the learner
     * must be an active participant of THIS offering), audited in the same statement.
     */
    async participantCard(
      tx: Executor,
      a: AccessSpec,
      userId: string,
    ): Promise<{ acc: AccessRow | null; row: Row | null }> {
      const res = await tx.execute(sql`
        WITH ${accessCte(a)},
        tgt AS (
          SELECT m.tenant_id, m.id AS membership_id, m.user_id
            FROM lms.tenant_memberships m
            JOIN lms.course_participants cp ON cp.tenant_id = m.tenant_id AND cp.membership_id = m.id
           WHERE m.tenant_id = ${a.tenantId}::uuid AND m.user_id = ${userId}::uuid
             AND cp.offering_id = ${a.offeringId}::uuid AND cp.participation = 'learner' AND cp.status = 'active'
             AND EXISTS (SELECT 1 FROM acc WHERE acc.visible AND acc.allowed)
        ), aud AS (${auditInsertFrom(
          {
            id: newAuditId(),
            tenantId: a.tenantId,
            actorUserId: a.userId,
            action: 'profile.viewed',
            targetType: 'profile',
          },
          {
            from: sql`(SELECT * FROM tgt WHERE tgt.user_id <> ${a.userId}::uuid) tgt`,
            targetId: sql`tgt.membership_id::text`,
            metadata: sql`jsonb_build_object('userId', tgt.user_id::text, 'via', 'offering', 'offeringId', ${a.offeringId}::text)`,
          },
        )})
        SELECT (SELECT to_jsonb(acc) FROM acc) AS acc, (SELECT ${cardJson} ${cardFrom}) AS row`);
      const r = res.rows[0];
      return { acc: (r?.acc as AccessRow | null) ?? null, row: (r?.row as Row | null) ?? null };
    },

    async moveToSection(
      tx: Executor,
      tenantId: string,
      userIds: string[],
      sectionId: string,
      actorUserId: string,
    ): Promise<MoveResult> {
      const ids = `{${userIds.join(',')}}`;
      const audit = auditInsertFrom(
        {
          id: sql`lms.uuid_v7()`,
          tenantId,
          actorUserId,
          action: 'profile.section_moved',
          targetType: 'profile',
        },
        {
          from: sql`old JOIN upd ON upd.id = old.id`,
          targetId: sql`old.id::text`,
          metadata: sql`jsonb_build_object('userId', old.user_id,
            'before', jsonb_build_object('sectionId', old.section_id),
            'after', jsonb_build_object('sectionId', ${sectionId}::text))`,
        },
      );
      const res = await tx.execute(sql`
        WITH target AS (
          SELECT s.id, s.batch_id FROM lms.sections s
           WHERE s.tenant_id = ${tenantId}::uuid AND s.id = ${sectionId}::uuid AND s.archived_at IS NULL
        ), old AS (
          SELECT p.id, p.section_id, m.user_id
            FROM lms.member_profiles p
            JOIN lms.tenant_memberships m ON m.tenant_id = p.tenant_id AND m.id = p.membership_id
            JOIN target t ON t.batch_id = p.batch_id
           WHERE p.tenant_id = ${tenantId}::uuid AND p.profile_type = 'student'
             AND m.user_id = ANY(${ids}::uuid[])
             FOR UPDATE OF p
        ), upd AS (
          UPDATE lms.member_profiles x SET section_id = ${sectionId}::uuid, updated_at = now() FROM old
           WHERE x.id = old.id AND x.section_id IS DISTINCT FROM ${sectionId}::uuid
          RETURNING x.id
        ), aud AS (${audit})
        SELECT EXISTS (SELECT 1 FROM target) AS target_found,
               COALESCE((SELECT array_agg(old.user_id) FROM old JOIN upd ON upd.id = old.id), '{}') AS moved_ids,
               COALESCE((SELECT array_agg(old.user_id) FROM old
                          WHERE old.section_id IS NOT DISTINCT FROM ${sectionId}::uuid), '{}') AS unchanged_ids`);
      const r = res.rows[0];
      return {
        targetFound: r?.target_found === true,
        movedIds: (r?.moved_ids as string[]) ?? [],
        unchangedIds: (r?.unchanged_ids as string[]) ?? [],
      };
    },
  };
}
export type ProfilesRepository = ReturnType<typeof createProfilesRepository>;
