import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  academicYears,
  batches,
  departments,
  programs,
  sections,
  terms,
} from '../src/modules/academics/academics.model';
import {
  ailabBudgetDays,
  ailabBudgetTenantDays,
  ailabCorpora,
  ailabDataAttemptCounters,
  ailabDataAttempts,
  ailabDataChallenges,
  ailabDocuments,
  ailabFlagGuesses,
  ailabGoldQuestions,
  ailabInteractions,
  ailabLlmCache,
  ailabLlmCalls,
  ailabProjectChecks,
  ailabPromptCases,
  ailabPromptChallenges,
  ailabPromptRunCases,
  ailabPromptRuns,
  ailabRagRuns,
  ailabSecurityAcks,
  ailabSecurityAttemptCounters,
  ailabSecurityAttempts,
  ailabSecurityChallenges,
  ailabUsageMonths,
} from '../src/modules/ailab/ailab.model';
import {
  memberActivityDays,
  rollupDirtyOfferings,
  rollupDirtyParticipants,
  rollupLearnerOffering,
  rollupOfferingDay,
  rollupOrgDay,
  rollupState,
  rollupTenantDay,
  usageSnapshots,
  videoWatchDays,
} from '../src/modules/analytics/analytics.model';
import {
  assessmentAccommodations,
  assessmentSlots,
  assessments,
  attemptEvents,
  attemptQuestions,
  attempts,
  regradeChanges,
  regradeRuns,
} from '../src/modules/assessments/assessments.model';
import {
  assignmentAttachments,
  assignmentExtensions,
  assignmentFeedbackFiles,
  assignmentGrades,
  assignmentLearners,
  assignments,
  assignmentUploads,
  submissionFiles,
  submissions,
} from '../src/modules/assignments/assignments.model';
import { auditLog, platformAuditLog } from '../src/modules/audit/audit.model';
import {
  authCommonTickets,
  authHandoffCodes,
  authMfaChallenges,
  authTokenPurpose,
  authTokens,
  mfaResetRequests,
  userCredentials,
  userMfa,
  userMfaRecoveryCodes,
} from '../src/modules/auth/auth.model';
import { userAvatars } from '../src/modules/avatars/avatars.model';
import { certificates } from '../src/modules/certificates/certificates.model';
import {
  programItemStats,
  programSkillStats,
  programStats,
} from '../src/modules/cohorts/cohorts.model';
import {
  contentItems,
  contentModules,
  offeringCopyRequests,
} from '../src/modules/content/content.model';
import {
  courseOfferings,
  courseParticipants,
  courseSyncPending,
  courses,
  offeringSections,
  offeringStatus,
  participantSource,
  participantStatus,
  participationType,
} from '../src/modules/courses/courses.model';
import { curriculumInstalls, curriculumKeys } from '../src/modules/curriculum/curriculum.model';
import { emailEvents, emailOutbox, emailSuppressions } from '../src/modules/email/email.model';
import { files } from '../src/modules/files/files.model';
import {
  gradebookCategories,
  gradebookEvents,
  gradebookItems,
  gradebookSnapshotRows,
  gradebooks,
  gradebookVersions,
  gradeOverrides,
  gradeScaleBands,
  gradeScales,
  manualMarkHistory,
  manualMarks,
  markImportCells,
  markImports,
} from '../src/modules/gradebook/gradebook.model';
import {
  importJobs,
  importKind,
  importRowStatus,
  importRows,
  importStatus,
} from '../src/modules/imports/imports.model';
import { jobStatus, jobs } from '../src/modules/jobs/jobs.model';
import {
  membershipDisplayOverrides,
  membershipRole,
  membershipStatus,
  tenantMemberships,
} from '../src/modules/memberships/memberships.model';
import {
  notificationPreferences,
  notifications,
  notifyContentMarks,
  notifyRuns,
  notifyScanState,
  platformNotifications,
} from '../src/modules/notifications/notifications.model';
import {
  accountErasureRequests,
  dataExports,
  erasureRequests,
} from '../src/modules/privacy/privacy.model';
import {
  memberProfileDetails,
  memberProfiles,
  profileType,
} from '../src/modules/profiles/profiles.model';
import {
  batchLearners,
  batchTrainers,
  learnerInterventions,
  programEvaluations,
  programSkills,
  stageOfferings,
  trainingBatches,
  trainingPrograms,
  trainingStages,
} from '../src/modules/programs/programs.model';
import { itemProgress } from '../src/modules/progress/progress.model';
import {
  questionBulkImports,
  questionBulkRows,
  questionFiles,
  questionImportRows,
  questionImports,
  questions,
  questionTags,
  questionVersions,
} from '../src/modules/questions/questions.model';
import { rateLimitCounters } from '../src/modules/ratelimit/ratelimit.model';
import {
  diagnosticScores,
  placementTests,
} from '../src/modules/recommendations/recommendations.model';
import { speakingRecordings } from '../src/modules/recordings/recordings.model';
import {
  badges,
  leaderboardMarks,
  leaderboardPrefs,
  leaderboardRows,
  leaderboardState,
  learnerBadges,
  learnerRewards,
  xpEvents,
  xpLedger,
} from '../src/modules/rewards/rewards.model';
import { rubrics, rubricVersions } from '../src/modules/rubrics/rubrics.model';
import { sessions } from '../src/modules/sessions/sessions.model';
import {
  learnerSkillScores,
  skillDirty,
  skillRollupState,
  skills,
  skillTags,
} from '../src/modules/skills/skills.model';
import { tenantSettings, tenantStatus, tenants } from '../src/modules/tenants/tenants.model';
import { unlockOverrides, unlockRules } from '../src/modules/unlock/unlock.model';
import { users } from '../src/modules/users/users.model';
import { videoAssets, videoCaptions } from '../src/modules/video/video.model';

const schema = {
  tenants,
  tenantSettings,
  users,
  tenantMemberships,
  membershipDisplayOverrides,
  dataExports,
  erasureRequests,
  accountErasureRequests,
  auditLog,
  platformAuditLog,
  userCredentials,
  authTokens,
  userMfa,
  userMfaRecoveryCodes,
  authCommonTickets,
  authHandoffCodes,
  authMfaChallenges,
  mfaResetRequests,
  sessions,
  membershipRole,
  membershipStatus,
  tenantStatus,
  authTokenPurpose,
  jobs,
  jobStatus,
  academicYears,
  terms,
  departments,
  programs,
  batches,
  sections,
  memberProfiles,
  memberProfileDetails,
  profileType,
  importJobs,
  importRows,
  importKind,
  importStatus,
  importRowStatus,
  courses,
  courseOfferings,
  offeringSections,
  courseParticipants,
  courseSyncPending,
  offeringStatus,
  participationType,
  participantSource,
  participantStatus,
  files,
  contentModules,
  offeringCopyRequests,
  contentItems,
  videoAssets,
  videoCaptions,
  itemProgress,
  questions,
  questionVersions,
  questionTags,
  questionFiles,
  questionImports,
  questionImportRows,
  questionBulkImports,
  questionBulkRows,
  assessments,
  assessmentSlots,
  assessmentAccommodations,
  attempts,
  attemptQuestions,
  attemptEvents,
  regradeRuns,
  regradeChanges,
  assignments,
  assignmentAttachments,
  assignmentExtensions,
  assignmentLearners,
  assignmentUploads,
  submissions,
  submissionFiles,
  assignmentGrades,
  assignmentFeedbackFiles,
  rubrics,
  rubricVersions,
  skills,
  skillTags,
  trainingPrograms,
  programSkills,
  trainingStages,
  stageOfferings,
  trainingBatches,
  batchLearners,
  batchTrainers,
  unlockRules,
  unlockOverrides,
  skillDirty,
  learnerSkillScores,
  skillRollupState,
  xpEvents,
  xpLedger,
  learnerRewards,
  badges,
  learnerBadges,
  leaderboardPrefs,
  leaderboardMarks,
  leaderboardState,
  leaderboardRows,
  placementTests,
  diagnosticScores,
  programStats,
  programItemStats,
  programSkillStats,
  learnerInterventions,
  programEvaluations,
  certificates,
  speakingRecordings,
  ailabLlmCache,
  ailabBudgetDays,
  ailabBudgetTenantDays,
  ailabLlmCalls,
  ailabUsageMonths,
  userAvatars,
  curriculumInstalls,
  curriculumKeys,
  ailabInteractions,
  ailabCorpora,
  ailabDocuments,
  ailabGoldQuestions,
  ailabRagRuns,
  ailabPromptChallenges,
  ailabPromptCases,
  ailabPromptRuns,
  ailabPromptRunCases,
  ailabDataChallenges,
  ailabDataAttempts,
  ailabDataAttemptCounters,
  ailabProjectChecks,
  ailabSecurityAcks,
  ailabSecurityChallenges,
  ailabSecurityAttempts,
  ailabSecurityAttemptCounters,
  ailabFlagGuesses,
  gradeScales,
  gradeScaleBands,
  gradebooks,
  gradebookCategories,
  gradebookItems,
  manualMarks,
  manualMarkHistory,
  gradeOverrides,
  gradebookEvents,
  gradebookVersions,
  gradebookSnapshotRows,
  markImports,
  markImportCells,
  memberActivityDays,
  videoWatchDays,
  rollupDirtyParticipants,
  rollupDirtyOfferings,
  rollupLearnerOffering,
  rollupOfferingDay,
  rollupOrgDay,
  rollupTenantDay,
  rollupState,
  usageSnapshots,
  notifications,
  notificationPreferences,
  platformNotifications,
  notifyContentMarks,
  notifyScanState,
  notifyRuns,
  emailOutbox,
  emailSuppressions,
  emailEvents,
  rateLimitCounters,
};

import { testOwnerPool } from './support';

let owner: pg.Pool;
beforeAll(() => {
  owner = testOwnerPool();
});
afterAll(async () => {
  await owner.end();
});

const norm = (t: string) =>
  t
    .replaceAll('"', '')
    .replace(/^lms\./, '')
    .replaceAll(', ', ',');

interface Col {
  type: string;
  notNull: boolean;
}

function drizzleSide(): Map<string, Map<string, Col>> {
  const out = new Map<string, Map<string, Col>>();
  for (const value of Object.values(schema)) {
    if (!(value instanceof PgTable)) continue;
    const cfg = getTableConfig(value);
    out.set(
      cfg.name,
      new Map(cfg.columns.map((c) => [c.name, { type: norm(c.getSQLType()), notNull: c.notNull }])),
    );
  }
  return out;
}

describe('Drizzle schema vs live lms schema', () => {
  it('tables, columns, types and nullability match', async () => {
    const { rows } = await owner.query<{
      tbl: string;
      col: string;
      type: string;
      notnull: boolean;
    }>(
      `SELECT c.relname AS tbl, a.attname AS col, format_type(a.atttypid, a.atttypmod) AS type,
              a.attnotnull AS notnull
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'lms' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
         AND c.relname NOT IN ('schema_migrations', 'role_password_state')`,
    );
    const live = new Map<string, Map<string, Col>>();
    for (const r of rows) {
      const cols = live.get(r.tbl) ?? new Map<string, Col>();
      cols.set(r.col, { type: norm(r.type), notNull: r.notnull });
      live.set(r.tbl, cols);
    }
    const mine = drizzleSide();

    expect([...live.keys()].sort()).toEqual([...mine.keys()].sort());
    for (const [table, cols] of mine) {
      const liveCols = live.get(table);
      expect([...(liveCols?.keys() ?? [])].sort(), `columns of ${table}`).toEqual(
        [...cols.keys()].sort(),
      );
      for (const [name, def] of cols) {
        expect(liveCols?.get(name), `${table}.${name}`).toEqual(def);
      }
    }
  });

  it('enum values match', async () => {
    const enums = {
      membership_role: schema.membershipRole,
      membership_status: schema.membershipStatus,
      tenant_status: schema.tenantStatus,
      auth_token_purpose: schema.authTokenPurpose,
    };
    for (const [name, def] of Object.entries(enums)) {
      const { rows } = await owner.query<{ enumlabel: string }>(
        `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
         WHERE t.typname = $1 AND t.typnamespace = 'lms'::regnamespace ORDER BY e.enumsortorder`,
        [name],
      );
      expect(
        rows.map((r) => r.enumlabel),
        name,
      ).toEqual([...def.enumValues]);
    }
  });
});
