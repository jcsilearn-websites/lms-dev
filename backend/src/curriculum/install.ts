import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import pg from 'pg';
import { buildApp } from '../app';
import { loadDotEnv, parseApiEnv } from '../config/env';
import { createLogger } from '../config/logger';
import type { AssessmentSettings, AssignmentSettings, QuestionInput } from '../contracts';
import type { RequestContext } from '../core/context';
import { createCapturingProvider } from '../core/mail';
import { createDb } from '../db/client';
import { connectionConfig } from '../db/connection';
import type { CurriculumOutline } from '../modules/curriculum';
import { assertInstallTarget } from '../program-package/guard';
import { installProgram } from '../program-package/install';
import {
  assignmentTitle,
  buildDefinition,
  CAPSTONE_MODULE,
  examTitle,
  FINAL_MODULE,
  FINAL_TITLE,
  LEVEL_MODULE,
  quizTitle,
} from './definition';
import { demoActivity } from './demo-activity';
import { markdownToDoc } from './markdown';
import { assetPath, finalTag, loadCurriculum, packageDir, poolTag, questionInput } from './source';
import type { AssignmentSource, BankQuestion, BlueprintLevel, Curriculum } from './types';

// pnpm curriculum:pro:install. Structure goes in through the program installer; every lesson, question, assessment, assignment,
// rubric and file then goes through the product's own services, acting as one named administrator who is made an instructor of
// the courses. Re-running changes only what changed: each object's content hash is kept in curriculum_keys.

export class CurriculumInstallError extends Error {}

export interface CurriculumInstallOptions {
  slug: string;
  as?: string | undefined;
  termId?: string | undefined;
  dryRun?: boolean | undefined;
  /** demo-* colleges only: enrol demo students and give them learning activity */
  demoActivity?: boolean | undefined;
  allowProduction?: boolean | undefined;
  confirmProduction?: string | undefined;
  log?: (m: string) => void;
}

export interface CurriculumInstallSummary {
  result: 'installed' | 'updated' | 'unchanged' | 'dry_run';
  courses: number;
  lessons: { total: number; written: number };
  questions: { total: number; written: number };
  assessments: { total: number; written: number };
  assignments: { total: number; written: number };
  files: { total: number; written: number };
}

const BATCH_NAME = 'AI Industry Ready: first cohort';
const LABS: Record<string, { label: string; path: string }[]> = {
  llm: [{ label: 'LLM Lab', path: '/ailab/llm' }],
  gen: [{ label: 'Prompt Arena', path: '/ailab/prompt' }],
  pbi: [{ label: 'Power BI and data lab', path: '/ailab/data' }],
  sec: [{ label: 'Security Lab', path: '/ailab/security' }],
};
// the platform refuses .md and .json uploads: those starter files are attached as text
const UPLOADABLE = new Set(['.txt', '.csv', '.pdf', '.png', '.jpg', '.zip', '.docx', '.xlsx']);
export const uploadName = (name: string) =>
  UPLOADABLE.has(extname(name).toLowerCase()) ? name : `${name}.txt`;

const hash = (v: unknown) =>
  createHash('sha256')
    .update(typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v))
    .digest('hex');
const uuidFrom = (s: string) => {
  const h = hash(s);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

type Level = 'easy' | 'medium' | 'hard';

/** `count` places shared over the groups in proportion to their size (largest remainder), never more than a group has. */
export function allocate(sizes: number[], count: number): number[] {
  const total = sizes.reduce((a, b) => a + b, 0);
  const want = Math.min(count, total);
  if (want === 0) return sizes.map(() => 0);
  const exact = sizes.map((s) => (s * want) / total);
  const out = exact.map(Math.floor);
  let left = want - out.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, r: x - Math.floor(x) }))
    .sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left === 0) break;
    if ((out[i] as number) < (sizes[i] as number)) {
      out[i] = (out[i] as number) + 1;
      left--;
    }
  }
  return out;
}

interface Slot {
  kind: 'pool';
  tag: string;
  difficulty?: Level;
  count: number;
  points: number;
}

/** The exit paper: held-out questions only, spread over modules and difficulties as the bank is. */
export function exitSlots(level: BlueprintLevel, bank: BankQuestion[]): Slot[] {
  const moduleOf = new Map(level.modules.flatMap((m) => m.lessons.map((l) => [l.id, m.id])));
  const groups: { tag: string; difficulty: Level; size: number }[] = [];
  for (const m of level.modules)
    for (const difficulty of ['easy', 'medium', 'hard'] as const) {
      const size = bank.filter(
        (q) => q.pool === 'exit' && moduleOf.get(q.lesson) === m.id && q.difficulty === difficulty,
      ).length;
      if (size > 0) groups.push({ tag: poolTag(m.id, true), difficulty, size });
    }
  const counts = allocate(
    groups.map((g) => g.size),
    level.exitPaper,
  );
  return groups.flatMap((g, i) =>
    (counts[i] as number) > 0
      ? [
          {
            kind: 'pool' as const,
            tag: g.tag,
            difficulty: g.difficulty,
            count: counts[i] as number,
            points: 1,
          },
        ]
      : [],
  );
}

export async function installCurriculum(
  opts: CurriculumInstallOptions,
): Promise<CurriculumInstallSummary> {
  loadDotEnv();
  const log = opts.log ?? (() => undefined);
  assertInstallTarget({
    slug: opts.slug,
    databaseUrls: [process.env.DATABASE_URL, process.env.DATABASE_APP_URL],
    allowProduction: opts.allowProduction,
    confirmProduction: opts.confirmProduction,
  });
  if (opts.demoActivity && !opts.slug.startsWith('demo-'))
    throw new CurriculumInstallError('--demo-activity is only for a demo-* college');
  const content = loadCurriculum();
  const missing = missingContent(content);
  if (missing.length > 0)
    throw new CurriculumInstallError(
      `the content is incomplete (run pnpm curriculum:check):\n  - ${missing.slice(0, 20).join('\n  - ')}`,
    );
  const definition = buildDefinition(content);
  const env = parseApiEnv({
    ...process.env,
    LOG_LEVEL: 'silent',
    RATE_LIMIT_STORE: 'memory',
    RATE_LIMIT_MAX: '1000000',
  });
  const owner = new pg.Client(
    connectionConfig(
      process.env.DATABASE_URL as string,
      env.DB_SSL as 'off' | 'no-verify' | 'verify-full',
      env.DB_SSL_CA,
    ),
  );
  await owner.connect();
  try {
    const structure = await installProgram(owner, definition, {
      slug: opts.slug,
      termId: opts.termId,
      dryRun: opts.dryRun,
    });
    const bp = content.blueprint;
    const totals = {
      courses: definition.courses.length,
      lessons: content.lessons.size,
      questions: [...content.banks.values()].reduce((n, b) => n + b.length, 0),
      assessments:
        bp.domains.flatMap((d) => d.levels).reduce((n, l) => n + l.modules.length + 1, 0) + 1,
      assignments: content.assignments.size,
      files: [...content.assignments.values()].reduce((n, a) => n + (a.assets?.length ?? 0), 0),
    };
    const summary: CurriculumInstallSummary = {
      result: structure.result === 'dry_run' ? 'dry_run' : 'unchanged',
      courses: totals.courses,
      lessons: { total: totals.lessons, written: 0 },
      questions: { total: totals.questions, written: 0 },
      assessments: { total: totals.assessments, written: 0 },
      assignments: { total: totals.assignments, written: 0 },
      files: { total: totals.files, written: 0 },
    };
    if (opts.dryRun) return { ...summary, result: 'dry_run' };
    const programId = structure.programId as string;
    const first = structure.result === 'installed';
    log(first ? 'structure installed' : 'structure already installed');
    await fill({
      owner,
      env,
      content,
      programId,
      slug: opts.slug,
      as: opts.as,
      demo: opts.demoActivity === true,
      summary,
      log,
    });
    const written = [
      summary.lessons,
      summary.questions,
      summary.assessments,
      summary.assignments,
      summary.files,
    ].some((x) => x.written > 0);
    summary.result = first ? 'installed' : written ? 'updated' : 'unchanged';
    return summary;
  } finally {
    await owner.end();
  }
}

function missingContent(c: Curriculum): string[] {
  const out = [...c.problems];
  for (const d of c.blueprint.domains)
    for (const l of d.levels) {
      for (const m of l.modules)
        for (const x of m.lessons)
          if (!c.lessons.has(x.id)) out.push(`lesson ${x.id} is not written`);
      if (!c.banks.get(l.courseCode)?.length) out.push(`no question bank for ${l.courseCode}`);
      if (!c.assignments.has(l.assignment)) out.push(`no assignment ${l.assignment}`);
    }
  for (const a of c.blueprint.capstone.assignments)
    if (!c.assignments.has(a)) out.push(`no assignment ${a}`);
  if (!c.banks.get(c.blueprint.capstone.courseCode)?.length) out.push('no final question bank');
  return out;
}

async function fill(args: {
  owner: pg.Client;
  env: ReturnType<typeof parseApiEnv>;
  content: Curriculum;
  programId: string;
  slug: string;
  as?: string | undefined;
  demo: boolean;
  summary: CurriculumInstallSummary;
  log: (m: string) => void;
}): Promise<void> {
  const { owner, env, content, programId, slug, summary, log } = args;
  const bp = content.blueprint;
  const code = bp.programCode;
  const one = async <T>(sql: string, params: unknown[]) =>
    (await owner.query(sql, params)).rows as T[];

  const [tenant] = await one<{ id: string }>('SELECT id FROM lms.tenants WHERE slug = $1', [slug]);
  const tenantId = tenant?.id as string;
  const [admin] = await one<{
    membership_id: string;
    user_id: string;
    email: string;
    display_name: string;
  }>(
    `SELECT u.membership_id, u.user_id, u.email, u.display_name
       FROM lms.member_identity u JOIN lms.tenant_memberships m ON m.tenant_id = u.tenant_id AND m.id = u.membership_id
      WHERE u.tenant_id = $1 AND m.status = 'active' AND m.role = 'institution_admin' AND ($2::text IS NULL OR lower(u.email) = lower($2))
      ORDER BY u.membership_id LIMIT 1`,
    [tenantId, args.as ?? null],
  );
  if (!admin)
    throw new CurriculumInstallError(
      args.as
        ? `${args.as} is not an active institution administrator of this college`
        : 'the college has no active institution administrator to install as',
    );
  const ctx: RequestContext = {
    userId: admin.user_id,
    tenantId,
    role: 'institution_admin',
    isPlatformAdmin: false,
    sessionId: uuidFrom(`curriculum:${tenantId}`),
    email: admin.email,
    displayName: admin.display_name,
    ip: null,
    userAgent: 'curriculum-install',
  };

  const db = createDb({
    url: env.DATABASE_APP_URL,
    ssl: env.DB_SSL,
    sslCa: env.DB_SSL_CA,
    max: 5,
    connectionTimeoutMs: 20_000,
    applicationName: `lms-curriculum-${randomBytes(3).toString('hex')}`,
  });
  const app = buildApp({
    env,
    db,
    logger: createLogger(env),
    emailProvider: createCapturingProvider(),
  });
  await app.ready();
  try {
    const m = app.modules;
    const keys = await m.curriculum.service.keys(tenantId, code);
    /** Runs `write` only when the content changed (or was never written); returns the id of the object. */
    const sync = async (
      key: string,
      kind: string,
      value: unknown,
      count: { written: number } | null,
      write: (existing: string | null) => Promise<string>,
    ): Promise<string> => {
      const contentHash = hash(value);
      const had = keys.get(key);
      if (had && had.contentHash === contentHash) return had.targetId;
      const targetId = await write(had?.targetId ?? null);
      await m.curriculum.service.saveKey(tenantId, code, { key, kind, targetId, contentHash });
      keys.set(key, { key, kind, targetId, contentHash });
      if (count) count.written++;
      return targetId;
    };

    // a batch with this administrator as instructor: participation is what grants editing a course
    const programs = m.programs.service;
    const batch = await programs.createBatch(ctx, programId, {
      requestKey: uuidFrom(`curriculum.batch:${tenantId}:${code}`),
      name: BATCH_NAME,
      startDate: new Date().toISOString().slice(0, 10),
    });
    if (batch.status !== 'closed') {
      await programs.addTrainer(ctx, batch.id, admin.membership_id, 'instructor');
      if (batch.status !== 'running')
        await programs.updateBatch(ctx, batch.id, { status: 'running' });
    }

    const rows = await one<{
      code: string;
      course_id: string;
      offering_id: string;
      status: string;
      module_title: string;
      title: string;
      id: string;
    }>(
      `SELECT c.code, c.id AS course_id, o.id AS offering_id, o.status, cm.title AS module_title, i.title, i.id
         FROM lms.stage_offerings s
         JOIN lms.course_offerings o ON o.tenant_id = s.tenant_id AND o.id = s.offering_id
         JOIN lms.courses c ON c.tenant_id = o.tenant_id AND c.id = o.course_id
         JOIN lms.content_modules cm ON cm.tenant_id = o.tenant_id AND cm.offering_id = o.id
         JOIN lms.content_items i ON i.tenant_id = cm.tenant_id AND i.module_id = cm.id
        WHERE s.tenant_id = $1 AND s.program_id = $2 AND i.deleted_at IS NULL`,
      [tenantId, programId],
    );
    const items = new Map(rows.map((r) => [`${r.code}\n${r.module_title}\n${r.title}`, r.id]));
    const courses = new Map(
      rows.map((r) => [
        r.code,
        { courseId: r.course_id, offeringId: r.offering_id, status: r.status },
      ]),
    );
    const course = (c: string) => {
      const found = courses.get(c);
      if (!found)
        throw new CurriculumInstallError(`course ${c} is not part of the installed program`);
      return found;
    };
    const item = (c: string, moduleTitle: string, title: string) => {
      const id = items.get(`${c}\n${moduleTitle}\n${title}`);
      if (!id)
        throw new CurriculumInstallError(
          `${c}: the item "${title}" of "${moduleTitle}" is not there (was it renamed? the installed program is not upgraded)`,
        );
      return id;
    };

    const question = async (courseCode: string, q: BankQuestion, tags: string[]) => {
      const input: QuestionInput = questionInput(q, tags);
      const { courseId } = course(courseCode);
      return sync(`q:${courseCode}:${q.id}`, 'question', input, summary.questions, async (id) => {
        if (id) {
          await m.questions.service.update(ctx, courseId, id, input);
          return id;
        }
        return (await m.questions.service.create(ctx, courseId, input)).id;
      });
    };

    const assessment = async (
      key: string,
      offeringId: string,
      itemId: string,
      settings: Partial<AssessmentSettings>,
      slots: Slot[],
    ) => {
      await sync(
        `assessment:${key}`,
        'assessment',
        { settings, slots },
        summary.assessments,
        async () => {
          await m.assessments.service.updateSettings(ctx, offeringId, itemId, settings);
          await m.assessments.service.replaceSlots(ctx, offeringId, itemId, slots);
          return itemId;
        },
      );
    };

    const putFile = async (offeringId: string, key: string, name: string, bytes: Buffer) =>
      sync(key, 'file', bytes, summary.files, async () => {
        const up = await m.files.service.requestUpload(ctx, offeringId, {
          name,
          size: bytes.length,
        });
        const target = new URL(up.upload.url, 'http://upload.local');
        const host = `${slug}.${env.APP_BASE_DOMAIN}:${env.APP_PUBLIC_PORT ?? 5173}`;
        const put = () =>
          app.inject({
            method: 'PUT',
            url: `${target.pathname}${target.search}`,
            headers: {
              ...up.upload.headers,
              host,
              origin: `http://${host}`,
              'x-requested-with': 'lms',
              'content-length': String(bytes.length),
            },
            payload: bytes,
          });
        let res = await put();
        // the signed-upload route is rate limited like any other: wait as told, then send the same bytes again
        for (let attempt = 0; res.statusCode === 429 && attempt < 5; attempt++) {
          const wait = Number(res.headers['retry-after']) || 15;
          await new Promise((resolve) => setTimeout(resolve, wait * 1000));
          res = await put();
        }
        if (res.statusCode >= 300)
          throw new CurriculumInstallError(`upload of ${name} failed: ${res.statusCode}`);
        const id = (up.row as { id: string }).id;
        await m.files.service.confirm(ctx, id);
        return id;
      });

    const assignment = async (
      a: AssignmentSource,
      courseCode: string,
      itemId: string,
    ): Promise<void> => {
      const { courseId, offeringId } = course(courseCode);
      const rubricInput = {
        title: a.rubric.title,
        criteria: a.rubric.criteria,
      };
      const rubricId = await sync(`rubric:${a.id}`, 'rubric', rubricInput, null, async (id) => {
        if (id) {
          await m.rubrics.service.update(ctx, courseId, id, rubricInput);
          return id;
        }
        const made = (await m.rubrics.service.create(ctx, courseId, rubricInput)) as {
          id?: string;
          rubricId?: string;
        };
        return (made.id ?? made.rubricId) as string;
      });
      const fileIds: string[] = [];
      for (const name of a.assets ?? [])
        fileIds.push(
          await putFile(
            offeringId,
            `file:${a.id}:${name}`,
            uploadName(name),
            readFileSync(assetPath(content.root, a.id, name)),
          ),
        );
      const settings: Partial<AssignmentSettings> = {
        instructions: markdownToDoc(a.brief) as never,
        maxPoints: a.maxPoints,
        passingScore: 50,
        allowText: a.submission.text,
        allowFile: a.submission.file,
        allowLink: a.submission.link,
        maxFiles: 5,
        releaseMode: 'manual',
      };
      await sync(
        `assignment:${a.id}`,
        'assignment',
        { settings, rubric: rubricInput, fileIds },
        summary.assignments,
        async () => {
          await m.assignments.service.updateSettings(ctx, offeringId, itemId, settings);
          await m.assignments.service.attachRubric(ctx, offeringId, itemId, rubricId);
          await m.assignments.service.replaceAttachments(ctx, offeringId, itemId, fileIds);
          return itemId;
        },
      );
    };

    const quizSettings: Partial<AssessmentSettings> = {
      kind: 'practice',
      attemptsAllowed: 20,
      shuffleQuestions: true,
      shuffleOptions: true,
      resultsVisibility: 'immediate',
      answersVisibility: 'immediate',
    };
    const examSettings = (minutes: number, attempts: number): Partial<AssessmentSettings> => ({
      kind: 'exam',
      timeLimitMinutes: minutes,
      attemptsAllowed: attempts,
      scoring: 'highest',
      passingScore: 60,
      shuffleQuestions: true,
      shuffleOptions: true,
      resultsVisibility: 'immediate',
      answersVisibility: 'never',
    });

    const outline: CurriculumOutline = {
      title: bp.title,
      outcomesStatus: '',
      programOutcomes: [],
      domains: [],
      capstone: { offeringId: '', assignments: [], final: { title: FINAL_TITLE, itemId: '' } },
    };
    const outcomes = JSON.parse(
      readFileSync(`${packageDir(content.root)}/outcomes.json`, 'utf8'),
    ) as {
      status: string;
      programOutcomes: { id: string; title: string }[];
      programSpecificOutcomes: { id: string; title: string }[];
      courseOutcomes: Record<
        string,
        CurriculumOutline['domains'][number]['levels'][number]['outcomes']
      >;
    };
    outline.outcomesStatus = outcomes.status;
    outline.programOutcomes = [
      ...outcomes.programOutcomes,
      ...outcomes.programSpecificOutcomes,
    ].map((o) => ({ id: o.id, title: o.title }));

    for (const d of bp.domains) {
      const levels: CurriculumOutline['domains'][number]['levels'] = [];
      for (const level of d.levels) {
        const c = level.courseCode;
        const { offeringId } = course(c);
        const bank = content.banks.get(c) ?? [];
        const moduleOf = new Map(level.modules.flatMap((x) => x.lessons.map((l) => [l.id, x.id])));
        const modules: CurriculumOutline['domains'][number]['levels'][number]['modules'] = [];
        for (const q of bank) {
          const moduleId = moduleOf.get(q.lesson);
          if (!moduleId)
            throw new CurriculumInstallError(`question ${q.id}: unknown lesson ${q.lesson}`);
          await question(c, q, [poolTag(moduleId, q.pool === 'exit'), q.lesson]);
        }
        for (const mod of level.modules) {
          const lessons: CurriculumOutline['domains'][number]['levels'][number]['modules'][number]['lessons'] =
            [];
          for (const l of mod.lessons) {
            const src = content.lessons.get(l.id);
            const title = (src?.title || l.title).trim().slice(0, 200);
            const itemId = item(c, mod.title, title);
            const body = markdownToDoc(src?.body ?? '') as never;
            await sync(`lesson:${l.id}`, 'item', body, summary.lessons, async () => {
              await m.content.service.updateItem(ctx, offeringId, itemId, { body });
              return itemId;
            });
            lessons.push({
              title,
              itemId,
              topics: l.topics.map((t) => t.title),
              minutes: src?.minutes || l.minutes,
            });
          }
          const quizId = item(c, mod.title, quizTitle(mod.title));
          const tag = poolTag(mod.id, false);
          const available = bank.filter(
            (q) => q.pool !== 'exit' && moduleOf.get(q.lesson) === mod.id,
          ).length;
          const count = Math.min(mod.quizSize, available);
          await assessment(
            `${mod.id}-quiz`,
            offeringId,
            quizId,
            quizSettings,
            count > 0 ? [{ kind: 'pool', tag, count, points: 1 }] : [],
          );
          modules.push({
            title: mod.title,
            hours: Math.round((lessons.reduce((n, l) => n + l.minutes, 0) / 60) * 10) / 10,
            lessons,
            quiz: { title: quizTitle(mod.title), itemId: quizId, questions: count },
          });
        }
        const examId = item(c, LEVEL_MODULE, examTitle(level.title));
        const slots = exitSlots(level, bank);
        await assessment(
          `${d.key}-${level.key}-exam`,
          offeringId,
          examId,
          examSettings(45, 2),
          slots,
        );
        const source = content.assignments.get(level.assignment) as AssignmentSource;
        const title = assignmentTitle(source, level.title);
        const assignmentId = item(c, LEVEL_MODULE, title);
        await assignment(source, c, assignmentId);
        levels.push({
          key: level.key,
          title: level.title,
          courseCode: c,
          offeringId,
          hours: Math.round(modules.reduce((n, x) => n + x.hours, source.hours)),
          modules,
          exam: {
            title: examTitle(level.title),
            itemId: examId,
            paper: slots.reduce((n, s) => n + s.count, 0),
            bank: bank.filter((q) => q.pool === 'exit').length,
          },
          assignment: { title, itemId: assignmentId },
          outcomes: outcomes.courseOutcomes[c] ?? [],
          labs: LABS[d.key] ?? [],
        });
        log(`${c}: done`);
      }
      outline.domains.push({ key: d.key, title: d.title, levels });
    }

    const cap = bp.capstone.courseCode;
    const capCourse = course(cap);
    outline.capstone.offeringId = capCourse.offeringId;
    for (const q of content.banks.get(cap) ?? []) {
      const domain = bp.domains.find((d) =>
        d.levels.some((l) => l.modules.some((x) => x.lessons.some((y) => y.id === q.lesson))),
      );
      if (!domain)
        throw new CurriculumInstallError(`final question ${q.id}: unknown lesson ${q.lesson}`);
      await question(cap, q, [finalTag(domain.key), q.lesson]);
    }
    for (const id of bp.capstone.assignments) {
      const source = content.assignments.get(id) as AssignmentSource;
      const title = assignmentTitle(source, id);
      const itemId = item(cap, CAPSTONE_MODULE, title);
      await assignment(source, cap, itemId);
      outline.capstone.assignments.push({ title, itemId });
    }
    const finalId = item(cap, FINAL_MODULE, FINAL_TITLE);
    const perDomain = Math.floor(bp.capstone.finalPaper / bp.domains.length);
    await assessment(
      'final',
      capCourse.offeringId,
      finalId,
      examSettings(60, 1),
      bp.domains.map((d) => ({ kind: 'pool', tag: finalTag(d.key), count: perDomain, points: 1 })),
    );
    outline.capstone.final.itemId = finalId;
    log(`${cap}: done`);

    for (const [c, o] of courses)
      if (o.status === 'draft') {
        await m.courses.service.publish(ctx, o.offeringId);
        log(`${c}: published`);
      }
    await programs.updateProgram(ctx, programId, { status: 'active' });
    await m.curriculum.service.saveInstall(tenantId, {
      programId,
      code,
      version: bp.version,
      outline,
    });
    if (args.demo) {
      const n = await demoActivity({ app, owner, content, outline, ctx, batchId: batch.id, log });
      log(`demo activity: ${n} learners`);
    }
    await m.background.drain();
  } finally {
    await app.close();
    await db.close();
  }
}
