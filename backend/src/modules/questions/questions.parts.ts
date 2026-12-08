import type { QuestionDto, QuestionInput } from '../../contracts';
import type { ErrorDetail } from '../../core/errors';
import {
  type AnswerKey,
  type Doc,
  type Presentation,
  randomOptionId,
  rich,
} from './questions.shared';

// The newer question types (step 15 B): matching, ordering, fill in the blanks, listening, writing, speaking. Same two halves as the older
// ones: `presentation` is what a learner may be sent, `answerKey` never leaves before release. Every part has a RANDOM id (kept through an
// edit), and where the order of the parts would be the answer they are stored sorted by id. Pure functions.

export const NEW_TYPES = [
  'matching',
  'ordering',
  'fill_blank',
  'listening',
  'writing',
  'speaking',
] as const;
export type NewType = (typeof NEW_TYPES)[number];
export const isNewType = (t: string): t is NewType => (NEW_TYPES as readonly string[]).includes(t);

/** The rubric a writing or speaking question is judged by, read by the caller from the course's rubrics. */
export interface PinnedRubric {
  rubricId: string;
  versionId: string;
  criteria: NonNullable<Presentation['criteria']>;
}

/** Every part id of a stored version: an edit may keep any of them. */
export function partIds(p: Presentation): string[] {
  return [
    ...(p.options ?? []).map((x) => x.id),
    ...(p.targets ?? []).map((x) => x.id),
    ...(p.blanks ?? []).map((x) => x.id),
    ...(p.items ?? []).flatMap((x) => [x.id, ...(x.options ?? []).map((o) => o.id)]),
  ];
}

const byId = <T extends { id: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => (a.id < b.id ? -1 : 1));

export function buildParts(
  input: QuestionInput,
  ctx: {
    known: ReadonlySet<string>;
    rubric: PinnedRubric | null;
    presentation: Presentation;
    answerKey: AnswerKey;
    problems: ErrorDetail[];
  },
): void {
  const { known, presentation, answerKey, problems } = ctx;
  const seen = new Set<string>();
  const bad = (path: string, message: string) => problems.push({ path, message });
  /** a part's id: a kept one (known, not used twice) or a new random one */
  const take = (id: string | undefined, path: string): string => {
    if (id !== undefined) {
      if (!known.has(id) || seen.has(id)) bad(path, 'unknown or repeated id');
      seen.add(id);
      return id;
    }
    let fresh = randomOptionId();
    while (seen.has(fresh) || known.has(fresh)) fresh = randomOptionId();
    seen.add(fresh);
    return fresh;
  };
  const text = (value: unknown, path: string): Doc => {
    const doc = rich(value, path, problems);
    if (!doc?.content?.length) bad(path, 'this needs text');
    return doc ?? { type: 'doc' };
  };
  const accepted = (list: readonly string[] | undefined, path: string): string[] => {
    const out = [...new Set((list ?? []).map((a) => a.trim()).filter(Boolean))];
    if (out.length === 0) bad(path, 'give at least one accepted answer');
    return out;
  };
  const comparison = () => {
    answerKey.ignoreCase = input.ignoreCase !== false;
    answerKey.collapseSpace = input.collapseSpace !== false;
  };

  if (input.type === 'matching') {
    const pairs = input.pairs ?? [];
    if (pairs.length < 2) bad('pairs', 'give at least two pairs');
    const lefts: { id: string; text: Doc }[] = [];
    const targets: { id: string; text: Doc }[] = [];
    const key: Record<string, string> = {};
    for (const [i, p] of pairs.entries()) {
      const left = take(p.id, `pairs[${i}].id`);
      const right = take(p.targetId, `pairs[${i}].targetId`);
      lefts.push({ id: left, text: text(p.left, `pairs[${i}].left`) });
      targets.push({ id: right, text: text(p.right, `pairs[${i}].right`) });
      key[left] = right;
    }
    for (const [i, d] of (input.distractors ?? []).entries())
      targets.push({
        id: take(d.id, `distractors[${i}].id`),
        text: text(d.text, `distractors[${i}].text`),
      });
    presentation.options = lefts;
    presentation.targets = byId(targets);
    answerKey.pairs = key;
    answerKey.partial = input.partialCredit === true;
  } else if (input.type === 'ordering') {
    const sequence = input.sequence ?? [];
    if (sequence.length < 2) bad('sequence', 'give at least two parts to put in order');
    const parts = sequence.map((p, i) => ({
      id: take(p.id, `sequence[${i}].id`),
      text: text(p.text, `sequence[${i}].text`),
    }));
    answerKey.order = parts.map((p) => p.id);
    // stored in id order: the authoring order IS the answer
    presentation.options = byId(parts);
    answerKey.partial = input.partialCredit === true;
  } else if (input.type === 'fill_blank') {
    const blanks = input.blanks ?? [];
    if (blanks.length < 1) bad('blanks', 'give at least one blank');
    const key: Record<string, string[]> = {};
    presentation.blanks = blanks.map((b, i) => {
      const id = take(b.id, `blanks[${i}].id`);
      key[id] = accepted(b.accepted, `blanks[${i}].accepted`);
      return { id, label: (b.label ?? '').trim() };
    });
    answerKey.blanks = key;
    answerKey.partial = input.partialCredit === true;
    comparison();
  } else if (input.type === 'listening') {
    if (!input.audio) bad('audio', 'a listening question needs its audio');
    else presentation.audio = { fileId: input.audio.fileId };
    if (input.maxPlays !== undefined) presentation.maxPlays = input.maxPlays;
    const transcript = input.transcript?.trim();
    if (input.showTranscript && !transcript) bad('transcript', 'write the transcript to show');
    if (transcript) {
      if (input.showTranscript) presentation.transcript = transcript;
      else answerKey.transcript = transcript;
    }
    const items = input.items ?? [];
    if (items.length < 1) bad('items', 'ask at least one thing about the audio');
    const key: NonNullable<AnswerKey['items']> = {};
    presentation.items = items.map((item, i) => {
      const path = `items[${i}]`;
      const id = take(item.id, `${path}.id`);
      const prompt = text(item.prompt, `${path}.prompt`);
      if (item.kind !== 'choice') {
        key[id] = { accepted: accepted(item.accepted, `${path}.accepted`) };
        return { id, kind: item.kind, prompt };
      }
      const opts = item.options ?? [];
      if (opts.length < 2) bad(`${path}.options`, 'give at least two options');
      const correct: string[] = [];
      const options = opts.map((o, j) => {
        const oid = take(o.id, `${path}.options[${j}].id`);
        if (o.correct) correct.push(oid);
        return { id: oid, text: text(o.text, `${path}.options[${j}].text`) };
      });
      if (correct.length < 1) bad(`${path}.options`, 'mark at least one option as correct');
      key[id] = { correct };
      return { id, kind: item.kind, prompt, options };
    });
    answerKey.items = key;
    comparison();
  } else {
    // writing and speaking: a person grades; the rubric is PINNED to the version current now (what the learner is told is what is applied)
    if (input.type === 'writing' && !ctx.rubric)
      bad('rubricId', 'a writing question needs a rubric');
    if (ctx.rubric) {
      presentation.criteria = ctx.rubric.criteria;
      answerKey.rubric = {
        rubricId: ctx.rubric.rubricId,
        versionId: ctx.rubric.versionId,
        criteria: ctx.rubric.criteria,
      };
    }
    if (input.type === 'speaking') presentation.maxSeconds = input.maxSeconds ?? 120;
    else if (input.maxWords !== undefined) presentation.maxWords = input.maxWords;
  }
}

/** The instructor's view of the parts of a stored version (only the fields the type has). */
export function partsDto(type: string, p: Presentation, k: AnswerKey): Partial<QuestionDto> {
  const textOf = (list: Presentation['options'], id: string) =>
    (list ?? []).find((x) => x.id === id)?.text ?? { type: 'doc' };
  const comparison = {
    ignoreCase: k.ignoreCase !== false,
    collapseSpace: k.collapseSpace !== false,
  };
  if (type === 'matching') {
    const used = new Set(Object.values(k.pairs ?? {}));
    return {
      pairs: (p.options ?? []).map((o) => {
        const targetId = k.pairs?.[o.id] ?? '';
        return {
          id: o.id,
          left: o.text as never,
          targetId,
          right: textOf(p.targets, targetId) as never,
        };
      }),
      distractors: (p.targets ?? []).filter((t) => !used.has(t.id)) as never,
    };
  }
  if (type === 'ordering')
    return {
      sequence: (k.order ?? []).map((id) => ({ id, text: textOf(p.options, id) as never })),
    };
  if (type === 'fill_blank')
    return {
      blanks: (p.blanks ?? []).map((b) => ({ ...b, accepted: k.blanks?.[b.id] ?? [] })),
      ...comparison,
    };
  if (type === 'listening')
    return {
      ...(p.audio ? { audio: p.audio } : {}),
      ...(p.maxPlays !== undefined ? { maxPlays: p.maxPlays } : {}),
      transcript: p.transcript ?? k.transcript ?? '',
      showTranscript: p.transcript !== undefined,
      items: (p.items ?? []).map((item) => {
        const correct = new Set(k.items?.[item.id]?.correct ?? []);
        return {
          id: item.id,
          kind: item.kind,
          prompt: item.prompt as never,
          options: (item.options ?? []).map((o) => ({
            id: o.id,
            text: o.text as never,
            correct: correct.has(o.id),
          })),
          accepted: k.items?.[item.id]?.accepted ?? [],
        };
      }),
      ...comparison,
    };
  if (type === 'writing') return { rubricId: k.rubric?.rubricId ?? null };
  if (type === 'speaking')
    return { rubricId: k.rubric?.rubricId ?? null, maxSeconds: p.maxSeconds ?? 120 };
  return {};
}
