import type pg from 'pg';

// Owner-connection helpers for DEVELOPMENT databases only (the dev-clean CLI and the benchmark).
// They delete rows the application role is not allowed to delete, so they must never be reachable
// from app code: nothing under src/modules or src/app imports this file.

/**
 * Removes a tenant and everything that belongs to it, including members who belong to no other
 * tenant (and are not platform admins). Runs inside the caller's transaction.
 */
export async function deleteTenantCascade(client: pg.Client, tenantId: string): Promise<void> {
  // The gradebook's history tables refuse DELETE for everybody (triggers). A DEV cleanup is the one place that removes them: the
  // triggers are switched off for the delete and always switched on again.
  const immutable: [string, string][] = [
    ['gradebook_snapshot_rows', 'gradebook_snapshot_rows_immutable'],
    ['gradebook_versions', 'gradebook_versions_immutable'],
    ['gradebook_events', 'gradebook_events_immutable'],
    ['manual_mark_history', 'manual_mark_history_immutable'],
    ['usage_snapshots', 'usage_snapshots_immutable'],
    ['program_evaluations', 'program_evaluations_immutable'],
    ['certificates', 'certificates_guard'],
    ['xp_ledger', 'xp_ledger_immutable'],
  ];
  try {
    for (const [table, trigger] of immutable)
      await client.query(`ALTER TABLE lms.${table} DISABLE TRIGGER ${trigger}`);
    for (const table of [
      // training programs (step 15): evaluations and certificates are append-only; the skill marks are written again by the
      // triggers of the tables deleted before them, so the marks are deleted last
      // XP, boards, placement profiles and program numbers (step 15 C)
      // AI Skills Lab (step 16): children first
      'ailab_flag_guesses',
      'ailab_security_attempt_counters',
      'ailab_security_attempts',
      'ailab_security_challenges',
      'ailab_security_acks',
      'ailab_project_checks',
      'ailab_data_attempt_counters',
      'ailab_data_attempts',
      'ailab_data_challenges',
      'ailab_prompt_run_cases',
      'ailab_prompt_runs',
      'ailab_prompt_cases',
      'ailab_prompt_challenges',
      'ailab_rag_runs',
      'ailab_gold_questions',
      'ailab_documents',
      'ailab_corpora',
      'ailab_interactions',
      'ailab_llm_calls',
      'ailab_llm_cache',
      'ailab_budget_days',
      'ailab_budget_tenant_days',
      'ailab_usage_months',
      'leaderboard_rows',
      'leaderboard_state',
      'leaderboard_prefs',
      'learner_badges',
      'badges',
      'learner_rewards',
      'xp_ledger',
      'xp_events',
      'program_item_stats',
      'program_skill_stats',
      'program_stats',
      'diagnostic_scores',
      'placement_tests',
      'certificates',
      'learner_interventions',
      'program_evaluations',
      'learner_skill_scores',
      'unlock_overrides',
      'unlock_rules',
      'batch_trainers',
      'batch_learners',
      'training_batches',
      'stage_offerings',
      'training_stages',
      'program_skills',
      'curriculum_installs',
      'curriculum_keys',
      'training_programs',
      'skill_tags',
      'skills',
      'skill_dirty',
      'skill_rollup_state',
      'usage_snapshots',
      'rollup_learner_offering',
      'rollup_offering_day',
      'rollup_org_day',
      'rollup_tenant_day',
      'rollup_state',
      'rollup_dirty_participants',
      'rollup_dirty_offerings',
      'video_watch_days',
      'member_activity_days',
      'mark_import_cells',
      'mark_imports',
      'gradebook_snapshot_rows',
      'gradebook_versions',
      'gradebook_events',
      'grade_overrides',
      'manual_mark_history',
      'manual_marks',
      'gradebook_items',
      'gradebook_categories',
      'gradebooks',
      'grade_scale_bands',
      'grade_scales',
    ])
      await client.query(`DELETE FROM lms.${table} WHERE tenant_id = $1`, [tenantId]);
  } finally {
    for (const [table, trigger] of immutable)
      await client.query(`ALTER TABLE lms.${table} ENABLE TRIGGER ${trigger}`);
  }
  // children before parents: nothing that history depends on is cascade-deleted (ON DELETE RESTRICT)
  // an account erasure points at the college request that made it
  await client.query(
    `DELETE FROM lms.account_erasure_requests WHERE user_id IN
       (SELECT user_id FROM lms.tenant_memberships WHERE tenant_id = $1)`,
    [tenantId],
  );
  for (const table of [
    'notifications',
    'notification_preferences',
    'notify_content_marks',
    'notify_runs',
    'notify_scan_state',
    'email_outbox',
    'auth_mfa_challenges',
    'auth_handoff_codes',
    'assignment_feedback_files',
    'assignment_grades',
    'assignment_uploads',
    'submission_files',
    'submissions',
    'assignment_learners',
    'assignment_extensions',
    'assignment_attachments',
    'assignments',
    'regrade_changes',
    'regrade_runs',
    'attempt_events',
    'speaking_recordings',
    'attempt_questions',
    'attempts',
    'assessment_accommodations',
    'assessment_slots',
    'assessments',
    'question_bulk_rows',
    'question_bulk_imports',
    'question_import_rows',
    'question_imports',
    'question_files',
    'question_tags',
    'item_progress',
    'content_items',
    'content_modules',
    'video_captions',
    'video_assets',
    'course_participants',
    'question_versions',
    'questions',
    'rubric_versions',
    'rubrics',
    'course_sync_pending',
    'offering_copy_requests',
    'offering_sections',
    'course_offerings',
    'courses',
    'files',
    'import_rows',
    'import_jobs',
    'jobs',
    'data_exports',
    'erasure_requests',
    'membership_display_overrides',
    'member_profile_details',
    'member_profiles',
    'sections',
    'batches',
    'programs',
    'departments',
    'terms',
    'academic_years',
  ]) {
    await client.query(`DELETE FROM lms.${table} WHERE tenant_id = $1`, [tenantId]);
  }
  // audit rows first: audit_log.actor_user_id has no ON DELETE action. The audit log refuses DELETE for everybody (trigger,
  // migration 0064); a DEV cleanup is the one place that removes rows, with the trigger switched off and always on again.
  try {
    await client.query('ALTER TABLE lms.audit_log DISABLE TRIGGER audit_log_append_only');
    await client.query('DELETE FROM lms.audit_log WHERE tenant_id = $1', [tenantId]);
  } finally {
    await client.query('ALTER TABLE lms.audit_log ENABLE TRIGGER audit_log_append_only');
  }
  await client.query('DELETE FROM lms.auth_tokens WHERE tenant_id = $1', [tenantId]);
  await client.query('DELETE FROM lms.sessions WHERE tenant_id = $1', [tenantId]);
  await client.query('DELETE FROM lms.tenant_settings WHERE tenant_id = $1', [tenantId]);
  const members = await client.query<{ user_id: string }>(
    'SELECT user_id FROM lms.tenant_memberships WHERE tenant_id = $1',
    [tenantId],
  );
  await client.query('DELETE FROM lms.tenant_memberships WHERE tenant_id = $1', [tenantId]);
  const ids = members.rows.map((r) => r.user_id);
  if (ids.length > 0) {
    await client.query(
      `DELETE FROM lms.users u
       WHERE u.id = ANY($1) AND NOT u.is_platform_admin
         AND NOT EXISTS (SELECT 1 FROM lms.tenant_memberships m WHERE m.user_id = u.id)`,
      [ids],
    );
  }
  // deleting content, participants and memberships above made the change triggers mark the college again: clear those marks last
  for (const table of [
    'rollup_dirty_participants',
    'rollup_dirty_offerings',
    'leaderboard_marks',
    'xp_events',
    'course_sync_pending',
    'jobs',
  ]) {
    await client.query(`DELETE FROM lms.${table} WHERE tenant_id = $1`, [tenantId]);
  }
  await client.query('DELETE FROM lms.tenants WHERE id = $1', [tenantId]);
}

export interface CleanResult {
  benchTenants: number;
  sessions: number;
  tokens: number;
  tenantAudit: number;
  platformAudit: number;
}

/** Slugs the seed creates: the sessions and auth audit noise of local use pile up in these. */
export const SEED_TENANT_SLUGS = ['alpha-college', 'beta-institute'];

/** Removes leftover benchmark tenants and the sessions / auth audit noise of the seeded tenants. */
export async function cleanDevNoise(client: pg.Client): Promise<CleanResult> {
  const result: CleanResult = {
    benchTenants: 0,
    sessions: 0,
    tokens: 0,
    tenantAudit: 0,
    platformAudit: 0,
  };
  await client.query('BEGIN');
  try {
    const bench = await client.query<{ id: string }>(
      "SELECT id FROM lms.tenants WHERE slug LIKE 'bench-%'",
    );
    for (const row of bench.rows) await deleteTenantCascade(client, row.id);
    result.benchTenants = bench.rowCount ?? 0;

    const seed = await client.query<{ id: string }>(
      'SELECT id FROM lms.tenants WHERE slug = ANY($1)',
      [SEED_TENANT_SLUGS],
    );
    const seedIds = seed.rows.map((r) => r.id);
    // sessions of seeded tenants and of platform admins (tenant-less sessions)
    result.sessions =
      (
        await client.query(
          'DELETE FROM lms.sessions WHERE tenant_id = ANY($1) OR tenant_id IS NULL',
          [seedIds],
        )
      ).rowCount ?? 0;
    result.tokens =
      (
        await client.query(
          'DELETE FROM lms.auth_tokens WHERE tenant_id = ANY($1) OR tenant_id IS NULL',
          [seedIds],
        )
      ).rowCount ?? 0;
    await client.query('ALTER TABLE lms.audit_log DISABLE TRIGGER audit_log_append_only');
    result.tenantAudit =
      (
        await client.query(
          "DELETE FROM lms.audit_log WHERE tenant_id = ANY($1) AND action LIKE 'auth.%'",
          [seedIds],
        )
      ).rowCount ?? 0;
    await client.query('ALTER TABLE lms.audit_log ENABLE TRIGGER audit_log_append_only');
    result.platformAudit =
      (await client.query("DELETE FROM lms.platform_audit_log WHERE action LIKE 'auth.%'"))
        .rowCount ?? 0;
    // seeded accounts: forget failed attempts / locks left by manual testing
    await client.query('UPDATE lms.user_credentials SET failed_attempts = 0, locked_until = NULL');
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }
  return result;
}
