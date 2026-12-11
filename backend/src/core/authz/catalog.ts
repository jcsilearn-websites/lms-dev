// The permission catalog: every permission the system knows, grouped by area. Authorization is
// always checked against these names, never against role strings in route or service code.
export const PERMISSION_GROUPS = {
  tenant: ['tenant.manage'],
  member: [
    'member.read',
    'member.invite',
    'member.update_role',
    'member.suspend',
    'member.remove',
    'member.unlock',
  ],
  audit: ['audit.read', 'report.view'],
  academic: ['academic.read', 'academic.manage'],
  profile: ['profile.read_own', 'profile.manage', 'profile.read_participant'],
  import: ['import.run'],
  notification: ['notification.settings.manage', 'email.suppression.manage'],
  privacy: ['privacy.erasure.approve'],
  recording: ['recording.review'],
  ailab: ['ailab.use', 'ailab.manage'],
  training: ['training.read', 'training.manage', 'skill.manage', 'reward.manage'],
  certificate: ['certificate.read', 'certificate.approve', 'certificate.revoke'],
  course: [
    'course.read',
    'course.create',
    'course.manage',
    'offering.manage',
    'participant.read',
    'unlock.override',
    'course.edit',
    'course.publish',
    'content.view',
    'assessment.create',
    'submission.create',
    'submission.grade',
    'grade.finalize',
    'grade.view_own',
    'progress.record',
    'progress.view_class',
    'question.read',
    'question.manage',
    'assessment.analyze',
    'assessment.view_accommodations',
    'assignment.manage',
    'assignment.view_extensions',
    'rubric.read',
    'rubric.manage',
    'gradebook.read',
    'gradebook.manage',
    'gradebook.enter_marks',
    'gradebook.override',
    'gradebook.approve',
    'gradescale.manage',
    'atrisk.view',
  ],
  platform: [
    'platform.tenant.read',
    'platform.tenant.manage',
    'platform.audit.read',
    'platform.user.unlock',
    'platform.usage.read',
    'platform.email.manage',
    'platform.account_erasure.manage',
    'platform.mfa_reset.manage',
    'platform.certificate.approve',
  ],
} as const;

export type PermissionGroup = keyof typeof PERMISSION_GROUPS;
export type Permission = (typeof PERMISSION_GROUPS)[PermissionGroup][number];

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(PERMISSION_GROUPS).flat();

/** What a participation in an OFFERING (one run of a course in a term) grants. */
export const PARTICIPATION_TYPES = ['instructor', 'assistant', 'learner'] as const;
export type ParticipationType = (typeof PARTICIPATION_TYPES)[number];

/** The account-level roles of the system: exactly three. */
export const ACCOUNT_ROLES = ['platform_admin', 'institution_admin', 'member'] as const;
export type AccountRole = (typeof ACCOUNT_ROLES)[number];

/** What each permission allows, in one line (shown in docs/permissions.md). Exhaustive on purpose. */
export const PERMISSION_DESCRIPTIONS: Readonly<Record<Permission, string>> = {
  'tenant.manage': 'Manage the college settings',
  'member.read': 'List and view the members of the college',
  'member.invite': 'Invite people and resend invites',
  'member.update_role': 'Change a member role (institution admin / member)',
  'member.suspend': 'Suspend and reactivate members',
  'member.remove': 'Remove a membership (the global user is kept)',
  'member.unlock': 'Clear a login lockout of a member',
  'audit.read': "Read the college's audit log",
  'report.view': 'View reports',
  'academic.read':
    'View the academic structure (years, terms, departments, programs, batches, sections)',
  'academic.manage': 'Create, change, archive and delete academic structure',
  'profile.read_own': 'View your own member profile',
  'profile.manage': 'View and change member profiles; move students between sections',
  'profile.read_participant':
    'See the profile card (identity and professional details) of a LEARNER of an offering: instructors and assistants of THAT offering; each view is audited',
  'import.run': 'Upload, validate, confirm and monitor bulk CSV imports',
  'course.read': 'View the course catalog of the college',
  'course.create': 'Create courses',
  'course.manage': 'Change and archive courses',
  'offering.manage':
    'Create and change offerings (a course in a term), assign instructors and assistants, enrol sections and learners',
  'unlock.override':
    'Open locked content for ONE learner, with a reason: instructors and assistants of THAT offering, institution admins',
  'participant.read':
    'See the class list and the section list of an offering: instructors and assistants of THAT offering, institution admins',
  'course.edit': 'Edit the content of an offering (modules, items, files)',
  'course.publish': 'Publish and unpublish an offering; copy content from another offering',
  'content.view': 'View the content of an offering',
  'progress.record': 'Record your own learning progress (watching, opening, marking done)',
  'progress.view_class': 'View the learning progress of the learners of an offering; export it',
  'question.read': 'See the question bank of a course (with the answer keys)',
  'question.manage': 'Create, edit (new version), archive and import questions of a course',
  'assessment.analyze': 'See the item analysis of an assessment',
  'assessment.view_accommodations':
    'See the accommodations (extra time) of the learners of an assessment, and their reasons',
  'assignment.manage':
    'Build assignments, set extensions, attach rubrics, release and download submissions',
  'assignment.view_extensions':
    'See the due-date extensions of the learners of an assignment, and their reasons',
  'rubric.read': 'See the rubrics of a course',
  'rubric.manage': 'Create, edit (new version) and archive the rubrics of a course',
  'gradebook.read':
    'View the gradebook of an offering (grid, explanations, snapshots) and export a locked one',
  'gradebook.manage':
    'Configure the gradebook (categories, weights, items, scale, rounding), submit it for approval',
  'gradebook.enter_marks':
    'Enter marks of manual gradebook items (assistants only in items that allow it) and import them from CSV',
  'gradebook.override': 'Override the mark of one learner in an item or the final, with a reason',
  'gradebook.approve':
    'Approve or return a submitted gradebook, unlock a locked one (with a reason), see the approval queue',
  'gradescale.manage': 'Create, change and archive the college grade scales',
  'atrisk.view':
    'See which learners are flagged by the at-risk rules (and why) in an offering: instructors, assistants, institution admins',
  'assessment.create': 'Build assessments, set accommodations',
  'submission.create': 'Take assessments (start, answer and submit attempts)',
  'submission.grade': 'Grade answers and see attempts (instructors and assistants)',
  'grade.finalize': 'Regrade and release the results of an assessment',
  'grade.view_own': 'See your own results (as far as the assessment allows)',
  'platform.tenant.read': 'View colleges and (audited) their members',
  'platform.tenant.manage': 'Create, rename, suspend colleges and invite their admins',
  'platform.audit.read': 'Read the platform audit log',
  'platform.user.unlock': 'Clear a login lockout (admin host)',
  'platform.usage.read': 'Read the monthly usage of every college (aggregates only, admin host)',
  'platform.email.manage':
    "Manage email delivery: clear any suppressed address, set a college's verified From address (admin host)",
  'notification.settings.manage':
    "Set the college's notification defaults, quiet hours, digest hour and email sender name",
  'email.suppression.manage': "See and clear bouncing email addresses of the college's members",
  'platform.mfa_reset.manage':
    'Reset the second factor of a person who lost it: file, approve (a third person), reject or cancel (admin host)',
  'platform.account_erasure.manage':
    'File, approve (a different platform administrator than the one who filed it), reject or cancel the erasure of a global account that has no active membership (admin host)',
  'training.read': 'See training programs, stages, batches and their learners',
  'training.manage':
    'Create and change training programs (stages, completion rules, levels) and batches; enrol learners and trainers in a batch',
  'certificate.read': "See the college's certificates and download their PDF",
  'certificate.approve':
    'Approve and issue a certificate to a learner who meets the completion rules; ask for the PDF to be made again (step-up)',
  'certificate.revoke': 'Revoke a certificate with a reason; the record is kept (step-up)',
  'platform.certificate.approve':
    'Give the second approval of a certificate of a program that asks for one: list the waiting certificates and approve (admin host, step-up)',
  'reward.manage':
    "Set the college's XP points and daily cap, its badges and its recommendation rules",
  'skill.manage':
    'Create skills, copy the platform default skills, tag questions, assessments and rubric criteria with skills',
  'privacy.erasure.approve':
    "Approve, reject or cancel a member's request to be erased from the college (never your own)",
  'ailab.use':
    'Use the AI Skills Lab (document-question experiments, sampling lab) while the college has switched it on; every AI call counts against a daily budget',
  'ailab.manage':
    'Switch the AI Skills Lab on for the college and set its daily call caps; create and edit its document collections, documents and test questions',
  'recording.review':
    "Hear any learner's recorded answer in the college (each time is audited); the staff of an offering hear theirs by participation",
};
