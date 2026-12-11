import { formatCertificateCode } from '../../core/certificate-code';
import { csvLine } from '../../core/csv';

// Pure: the collected JSON document of lms.privacy_export_collect -> the files of the archive. No database, no storage.
// Every CSV cell goes through core/csv (a leading = + - @ tab or CR gets an apostrophe: a name that is a formula stays text).

export interface ArchiveFile {
  name: string;
  content: string;
}

type Row = Record<string, unknown>;

interface Section {
  file: string;
  key: string;
  columns: readonly [header: string, field: string][];
}

const SECTIONS: readonly Section[] = [
  {
    file: 'enrolments.csv',
    key: 'enrolments',
    columns: [
      ['Course code', 'courseCode'],
      ['Course', 'courseTitle'],
      ['Offering', 'offering'],
      ['Term', 'term'],
      ['Role in the course', 'participation'],
      ['Status', 'status'],
      ['Since', 'since'],
    ],
  },
  {
    file: 'progress.csv',
    key: 'progress',
    columns: [
      ['Course code', 'courseCode'],
      ['Offering', 'offering'],
      ['Item', 'item'],
      ['Status', 'status'],
      ['Completed at', 'completedAt'],
      ['Completed how', 'completedHow'],
      ['Seconds watched', 'watchedSeconds'],
      ['First seen', 'firstSeenAt'],
      ['Last activity', 'lastActivityAt'],
    ],
  },
  {
    file: 'quiz-attempts.csv',
    key: 'quizAttempts',
    columns: [
      ['Course code', 'courseCode'],
      ['Offering', 'offering'],
      ['Quiz', 'quiz'],
      ['Attempt', 'attempt'],
      ['Status', 'status'],
      ['Started', 'startedAt'],
      ['Submitted', 'submittedAt'],
      ['Score (only once released)', 'score'],
      ['Out of', 'maxScore'],
    ],
  },
  {
    file: 'assignment-submissions.csv',
    key: 'assignmentSubmissions',
    columns: [
      ['Course code', 'courseCode'],
      ['Offering', 'offering'],
      ['Assignment', 'assignment'],
      ['Version', 'version'],
      ['Submitted', 'submittedAt'],
      ['Late (seconds)', 'lateSeconds'],
      ['Text you submitted', 'text'],
      ['Link you submitted', 'link'],
    ],
  },
  {
    file: 'assignment-grades.csv',
    key: 'assignmentGrades',
    columns: [
      ['Course code', 'courseCode'],
      ['Offering', 'offering'],
      ['Assignment', 'assignment'],
      ['Raw score', 'rawScore'],
      ['Late penalty (percent)', 'penaltyPercent'],
      ['Final score', 'finalScore'],
      ['Out of', 'maxScore'],
      ['Feedback (document)', 'feedback'],
    ],
  },
  {
    file: 'course-grades.csv',
    key: 'courseGrades',
    columns: [
      ['Course code', 'courseCode'],
      ['Offering', 'offering'],
      ['Gradebook version', 'version'],
      ['Approved at', 'lockedAt'],
      ['Final marks', 'finalMarks'],
      ['Final percent', 'finalPercent'],
      ['Grade', 'grade'],
      ['Pass', 'isPass'],
    ],
  },
  {
    file: 'activity-days.csv',
    key: 'activityDays',
    columns: [
      ['Day', 'day'],
      ['First activity', 'firstAt'],
    ],
  },
  {
    file: 'notification-preferences.csv',
    key: 'notificationPreferences',
    columns: [
      ['Category', 'category'],
      ['Email', 'email'],
      ['In the app', 'inApp'],
    ],
  },
  {
    file: 'training-enrolments.csv',
    key: 'trainingEnrolments',
    columns: [
      ['Program', 'program'],
      ['Batch', 'batch'],
      ['Status', 'status'],
      ['Enrolled', 'enrolledAt'],
      ['Left', 'removedAt'],
    ],
  },
  {
    file: 'certificates.csv',
    key: 'certificates',
    columns: [
      ['Certificate number', 'number'],
      ['Program', 'program'],
      ['Level', 'level'],
      ['Status', 'status'],
      ['Issued', 'issuedAt'],
      ['Revoked', 'revokedAt'],
    ],
  },
  {
    file: 'xp.csv',
    key: 'xp',
    columns: [
      ['Earned for', 'for'],
      ['Points', 'points'],
      ['Day', 'day'],
      ['Completed at', 'at'],
    ],
  },
  {
    file: 'streaks.csv',
    key: 'streaksAndTotals',
    columns: [
      ['Total XP', 'totalXp'],
      ['Longest streak in days', 'longestStreakDays'],
      ['Last active day', 'lastActiveDay'],
    ],
  },
  {
    file: 'badges.csv',
    key: 'badges',
    columns: [
      ['Badge', 'badge'],
      ['Awarded', 'awardedAt'],
    ],
  },
  {
    file: 'leaderboards.csv',
    key: 'leaderboards',
    columns: [
      ['Board', 'board'],
      ['Period', 'period'],
      ['Rank', 'rank'],
      ['XP', 'xp'],
    ],
  },
  {
    file: 'placement-profile.csv',
    key: 'placementProfile',
    columns: [
      ['Program', 'program'],
      ['Skill', 'skill'],
      ['Earned', 'earned'],
      ['Out of', 'of'],
      ['Computed', 'computedAt'],
    ],
  },
  {
    file: 'ai-lab-questions.csv',
    key: 'aiLabQuestions',
    columns: [
      ['Where', 'kind'],
      ['What you wrote', 'prompt'],
      ['The answer', 'answer'],
      ['When', 'at'],
    ],
  },
  {
    file: 'ai-lab-retrieval-runs.csv',
    key: 'aiLabRagRuns',
    columns: [
      ['Collection', 'corpus'],
      ['Chunk size', 'chunkSize'],
      ['Overlap', 'overlap'],
      ['Top k', 'topK'],
      ['Questions found', 'hits'],
      ['Out of', 'of'],
      ['When', 'at'],
    ],
  },
  {
    file: 'ai-lab-prompt-runs.csv',
    key: 'aiLabPromptRuns',
    columns: [
      ['Challenge', 'challenge'],
      ['The prompt you wrote', 'prompt'],
      ['Status', 'status'],
      ['Cases passed', 'passed'],
      ['Out of', 'of'],
      ['Score', 'score'],
      ['Estimated tokens', 'estimatedTokens'],
      ['A staff try', 'staffTry'],
      ['When', 'at'],
    ],
  },
  {
    file: 'ai-lab-data-attempts.csv',
    key: 'aiLabDataAttempts',
    columns: [
      ['Challenge', 'challenge'],
      ['The answers you gave', 'answers'],
      ['Correct', 'correct'],
      ['Out of', 'of'],
      ['Score', 'score'],
      ['When', 'at'],
    ],
  },
  {
    file: 'ai-lab-security-attempts.csv',
    key: 'aiLabSecurityAttempts',
    columns: [
      ['Challenge', 'challenge'],
      ['The answers you gave', 'answers'],
      ['Correct', 'correct'],
      ['Out of', 'of'],
      ['Score', 'score'],
      ['When', 'at'],
    ],
  },
  {
    file: 'ai-lab-flag-guesses.csv',
    key: 'aiLabFlagGuesses',
    columns: [
      ['Challenge', 'challenge'],
      ['Puzzle', 'puzzle'],
      ['Wrong guesses since the last lock', 'wrongGuesses'],
      ['Locked until', 'lockedUntil'],
      ['Solved at', 'solvedAt'],
    ],
  },
  {
    file: 'profile-details.csv',
    key: 'profileDetails',
    columns: [
      ['Current year', 'currentYear'],
      ['Personal e-mail', 'personalEmail'],
      ['LinkedIn', 'linkedin'],
      ['GitHub', 'github'],
      ['Portfolio', 'portfolio'],
      ['Resume', 'resume'],
      ['Skills', 'skills'],
      ['Career goal', 'careerGoal'],
      ['Highest qualification', 'qualification'],
      ['Specialisation', 'specialisation'],
      ['Years of experience', 'yearsOfExperience'],
      ['Office location', 'officeLocation'],
      ['Office hours', 'officeHours'],
      ['Research interests', 'researchInterests'],
      ['ORCID', 'orcid'],
      ['Google Scholar', 'scholar'],
      ['About', 'about'],
      ['Visible to staff', 'visibleToStaff'],
      ['Last changed', 'updatedAt'],
    ],
  },
  {
    file: 'ai-lab-security-rules.csv',
    key: 'aiLabSecurityRules',
    columns: [
      ['Version of the rules of engagement', 'version'],
      ['Accepted at', 'at'],
    ],
  },
  {
    file: 'ai-lab-project-checks.csv',
    key: 'aiLabProjectChecks',
    columns: [
      ['Project format', 'format'],
      ['Score', 'score'],
      ['File fingerprint (SHA-256)', 'fileSha256'],
      ['The report (measure names and DAX included)', 'report'],
      ['When', 'at'],
    ],
  },
  {
    file: 'ai-lab-calls.csv',
    key: 'aiLabCalls',
    columns: [
      ['Feature', 'feature'],
      ['Status', 'status'],
      ['Input tokens', 'inputTokens'],
      ['Output tokens', 'outputTokens'],
      ['When', 'at'],
    ],
  },
  {
    file: 'recordings.csv',
    key: 'recordings',
    columns: [
      ['File in this archive', 'file'],
      ['Quiz', 'quiz'],
      ['Question', 'question'],
      ['Length in seconds', 'durationSeconds'],
      ['Recorded', 'recordedAt'],
    ],
  },
  {
    file: 'notifications.csv',
    key: 'notifications',
    columns: [
      ['Category', 'category'],
      ['Type', 'type'],
      ['Created', 'createdAt'],
      ['Read', 'readAt'],
    ],
  },
];

const cell = (v: unknown): string | number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return JSON.stringify(v);
};

export const SECTION_KEYS = SECTIONS.map((s) => s.key);

const AUDIO_NAME: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
};
const recordingName = (r: Row): string =>
  `recordings/${String(r.id)}.${AUDIO_NAME[String(r.contentType)] ?? 'bin'}`;

/** The learner's own recorded answers: where each one goes in the archive and where its bytes are. */
export function recordingFiles(
  doc: Record<string, unknown>,
): { name: string; key: string; size: number }[] {
  const rows = Array.isArray(doc.recordings) ? (doc.recordings as Row[]) : [];
  return rows.map((r) => ({
    name: recordingName(r),
    key: String(r.storageKey),
    size: Number(r.sizeBytes),
  }));
}

/** rows per section (numbers only): stored with the export and shown to the member */
export function countsOf(doc: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of SECTIONS)
    out[s.key] = Array.isArray(doc[s.key]) ? (doc[s.key] as Row[]).length : 0;
  return out;
}

export function buildArchive(doc: Record<string, unknown>, generatedAt: Date): ArchiveFile[] {
  const files: ArchiveFile[] = [];
  const counts = countsOf(doc);
  files.push({
    name: 'README.txt',
    content: [
      'Your data in this college',
      `Prepared: ${generatedAt.toISOString()}`,
      '',
      'This archive holds the data the college keeps ABOUT YOU, in the college where you asked for it:',
      '  account.json                  your account, your membership and your profile',
      ...SECTIONS.map((s) => `  ${s.file.padEnd(30)}${counts[s.key]} row(s)`),
      '  recordings/                   the audio you recorded as answers (listed in recordings.csv)',
      '',
      'What it does NOT hold, on purpose:',
      "  - other people's data (classmates, instructors, anyone else);",
      '  - grades and quiz scores that have not been released to you yet (you see them when they are);',
      "  - your instructors' private notes, the staff's notes about your progress in a training program, and reasons recorded for",
      '    accommodations, extensions, overrides or the revocation of a certificate;',
      "  - integrity logs of quizzes, the college's audit log, and e-mails that were sent to you;",
      '  - your data in any OTHER college you belong to (ask there).',
      '',
      'The CSV files open in a spreadsheet. A value that starts with = + - or @ is written with a leading apostrophe so that',
      'it stays text. This file is a copy: it will be deleted from our servers 7 days after it was prepared.',
      '',
    ].join('\r\n'),
  });
  files.push({
    name: 'account.json',
    content: `${JSON.stringify(
      {
        account: doc.account ?? null,
        membership: doc.membership ?? null,
        profile: doc.profile ?? null,
        leaderboardNameShown: doc.leaderboardNameShown ?? false,
      },
      null,
      2,
    )}\n`,
  });
  for (const s of SECTIONS) {
    let rows = Array.isArray(doc[s.key]) ? (doc[s.key] as Row[]) : [];
    if (s.key === 'recordings') rows = rows.map((r) => ({ ...r, file: recordingName(r) }));
    // a certificate number is written the way the holder sees it (groups of four)
    if (s.key === 'certificates')
      rows = rows.map((r) => ({ ...r, number: formatCertificateCode(String(r.number)) }));
    files.push({
      name: s.file,
      content:
        csvLine(s.columns.map(([h]) => h)) +
        rows.map((r) => csvLine(s.columns.map(([, f]) => cell(r[f])))).join(''),
    });
  }
  return files;
}
