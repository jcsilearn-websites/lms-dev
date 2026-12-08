import type { AttemptQuestion, QuestionDto, QuestionInput } from '@lms/backend/contracts';
import { plainText } from '../../../../shared/richtext/RichTextView';

// The question editor's form: what the author types, how it becomes the API's input, what is still missing (in plain words), and what a
// learner would be sent (for the preview). Pure functions, no React: unit tested in test/question-editor.test.tsx.

export type QuestionKind = QuestionInput['type'];
type Doc = QuestionInput['stem'];

/** The server's limits for a listening prompt (modules/files). A test fails when these drift. */
export const AUDIO_MAX_MB = 25;
export const AUDIO_MAX_MINUTES = 15;
export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'mp4', 'webm', 'weba'];
export const SPEAKING_SECONDS = { min: 5, max: 600 };
export const MAX_PARTS = 20;
export const MAX_AUDIO_PLAYS = 10;
export const MAX_TRANSCRIPT_CHARS = 5000;
export const MAX_ACCEPTED = 30;
export const MAX_OPTIONS = 10;

let rows = 0;
/** a key of a row that stays with it when rows move */
export const rowKey = () => {
  rows += 1;
  return `row-${rows}`;
};

export interface OptionRow {
  k: string;
  id?: string | undefined;
  text: string;
  correct: boolean;
}
export interface TextRow {
  k: string;
  id?: string | undefined;
  text: string;
}
export interface PairRow {
  k: string;
  id?: string | undefined;
  targetId?: string | undefined;
  left: string;
  right: string;
}
export interface BlankRow {
  k: string;
  id?: string | undefined;
  label: string;
  /** one accepted answer per line */
  accepted: string;
}
export interface ItemRow {
  k: string;
  id?: string | undefined;
  kind: 'choice' | 'blank' | 'text';
  prompt: string;
  options: OptionRow[];
  accepted: string;
}

export interface Form {
  type: QuestionKind;
  difficulty: 'easy' | 'medium' | 'hard';
  stem: unknown;
  options: OptionRow[];
  partialCredit: boolean;
  trueIsCorrect: boolean;
  numValue: string;
  numTolerance: string;
  numMode: 'absolute' | 'percent';
  shortMode: 'auto' | 'manual';
  accepted: string;
  maxWords: string;
  pairs: PairRow[];
  distractors: TextRow[];
  sequence: TextRow[];
  blanks: BlankRow[];
  ignoreCase: boolean;
  collapseSpace: boolean;
  audio: { fileId: string; name: string } | null;
  /** '' = no limit */
  maxPlays: string;
  transcript: string;
  showTranscript: boolean;
  items: ItemRow[];
  rubricId: string;
  maxSeconds: string;
  explanation: string;
  tags: string;
  images: { fileId: string; alt: string }[];
}

export const newOption = (correct = false): OptionRow => ({ k: rowKey(), text: '', correct });
export const newText = (): TextRow => ({ k: rowKey(), text: '' });
export const newPair = (): PairRow => ({ k: rowKey(), left: '', right: '' });
export const newBlank = (): BlankRow => ({ k: rowKey(), label: '', accepted: '' });
export const newItem = (): ItemRow => ({
  k: rowKey(),
  kind: 'choice',
  prompt: '',
  options: [newOption(true), newOption()],
  accepted: '',
});

export const blankForm = (type: QuestionKind = 'single_choice'): Form => ({
  type,
  difficulty: 'medium',
  stem: null,
  options: [newOption(true), newOption()],
  partialCredit: false,
  trueIsCorrect: true,
  numValue: '',
  numTolerance: '0',
  numMode: 'absolute',
  shortMode: 'auto',
  accepted: '',
  maxWords: '',
  pairs: [newPair(), newPair()],
  distractors: [],
  sequence: [newText(), newText()],
  blanks: [newBlank()],
  ignoreCase: true,
  collapseSpace: true,
  audio: null,
  maxPlays: '',
  transcript: '',
  showTranscript: false,
  items: [newItem()],
  rubricId: '',
  maxSeconds: '120',
  explanation: '',
  tags: '',
  images: [],
});

const optionRow = (o: { id: string; text: unknown; correct: boolean }): OptionRow => ({
  k: rowKey(),
  id: o.id,
  text: plainText(o.text),
  correct: o.correct,
});
const textRow = (o: { id: string; text: unknown }): TextRow => ({
  k: rowKey(),
  id: o.id,
  text: plainText(o.text),
});

export function fromQuestion(q: QuestionDto): Form {
  const base = blankForm(q.type);
  return {
    ...base,
    difficulty: q.difficulty,
    stem: q.stem,
    options: q.options.length > 0 ? q.options.map(optionRow) : base.options,
    partialCredit: q.partialCredit,
    trueIsCorrect: q.trueIsCorrect ?? true,
    numValue: q.numeric ? String(q.numeric.value) : '',
    numTolerance: q.numeric ? String(q.numeric.tolerance) : '0',
    numMode: q.numeric?.mode ?? 'absolute',
    shortMode: q.shortAnswer?.mode ?? 'auto',
    accepted: (q.shortAnswer?.accepted ?? []).join('\n'),
    maxWords: q.maxWords ? String(q.maxWords) : '',
    pairs:
      q.pairs?.map((p) => ({
        k: rowKey(),
        id: p.id,
        targetId: p.targetId,
        left: plainText(p.left),
        right: plainText(p.right),
      })) ?? base.pairs,
    distractors: q.distractors?.map(textRow) ?? [],
    sequence: q.sequence?.map(textRow) ?? base.sequence,
    blanks:
      q.blanks?.map((b) => ({
        k: rowKey(),
        id: b.id,
        label: b.label,
        accepted: b.accepted.join('\n'),
      })) ?? base.blanks,
    ignoreCase: q.ignoreCase ?? true,
    collapseSpace: q.collapseSpace ?? true,
    audio: q.audio ? { fileId: q.audio.fileId, name: '' } : null,
    maxPlays: q.maxPlays ? String(q.maxPlays) : '',
    transcript: q.transcript ?? '',
    showTranscript: q.showTranscript ?? false,
    items:
      q.items?.map((i) => ({
        k: rowKey(),
        id: i.id,
        kind: i.kind,
        prompt: plainText(i.prompt),
        options: i.options.length > 0 ? i.options.map(optionRow) : [newOption(true), newOption()],
        accepted: i.accepted.join('\n'),
      })) ?? base.items,
    rubricId: q.rubricId ?? '',
    maxSeconds: String(q.maxSeconds ?? 120),
    explanation: q.explanation ? plainText(q.explanation) : '',
    tags: q.tags.join(', '),
    images: q.images,
  };
}

/** Plain text stored as the same validated rich-text tree the editor produces. */
export const doc = (text: string): Doc =>
  ({
    type: 'doc',
    content: text
      .split('\n')
      .filter((l) => l.trim() !== '')
      .map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })),
  }) as Doc;

export const lines = (text: string): string[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
const num = (text: string): number => Number(text.trim().replace(',', '.'));
const kept = (id: string | undefined) => (id ? { id } : {});
const optionInput = (o: OptionRow) => ({ ...kept(o.id), text: doc(o.text), correct: o.correct });

export const isChoice = (t: QuestionKind) => t === 'single_choice' || t === 'multiple_choice';
export const usesRubric = (t: QuestionKind) => t === 'writing' || t === 'speaking';

export function toInput(f: Form): QuestionInput {
  const base: QuestionInput = {
    type: f.type,
    difficulty: f.difficulty,
    stem: (f.stem ?? { type: 'doc', content: [] }) as Doc,
    tags: f.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    ...(f.images.length > 0 ? { images: f.images } : {}),
    ...(f.explanation.trim() ? { explanation: doc(f.explanation) } : {}),
  };
  const comparison = { ignoreCase: f.ignoreCase, collapseSpace: f.collapseSpace };
  switch (f.type) {
    case 'single_choice':
      return { ...base, options: f.options.map(optionInput) };
    case 'multiple_choice':
      return { ...base, options: f.options.map(optionInput), partialCredit: f.partialCredit };
    case 'true_false':
      return { ...base, trueIsCorrect: f.trueIsCorrect };
    case 'numeric':
      return {
        ...base,
        numeric: {
          value: num(f.numValue),
          tolerance: num(f.numTolerance || '0'),
          mode: f.numMode,
        },
      };
    case 'short_answer':
      return {
        ...base,
        shortAnswer: {
          mode: f.shortMode,
          ...(f.shortMode === 'auto' ? { accepted: lines(f.accepted) } : {}),
        },
      };
    case 'matching':
      return {
        ...base,
        pairs: f.pairs.map((p) => ({
          ...kept(p.id),
          ...(p.targetId ? { targetId: p.targetId } : {}),
          left: doc(p.left),
          right: doc(p.right),
        })),
        distractors: f.distractors.map((d) => ({ ...kept(d.id), text: doc(d.text) })),
        partialCredit: f.partialCredit,
      };
    case 'ordering':
      return {
        ...base,
        sequence: f.sequence.map((s) => ({ ...kept(s.id), text: doc(s.text) })),
        partialCredit: f.partialCredit,
      };
    case 'fill_blank':
      return {
        ...base,
        blanks: f.blanks.map((b) => ({
          ...kept(b.id),
          label: b.label.trim(),
          accepted: lines(b.accepted),
        })),
        partialCredit: f.partialCredit,
        ...comparison,
      };
    case 'listening':
      return {
        ...base,
        ...(f.audio ? { audio: { fileId: f.audio.fileId } } : {}),
        ...(f.maxPlays ? { maxPlays: Number(f.maxPlays) } : {}),
        ...(f.transcript.trim() ? { transcript: f.transcript.trim() } : {}),
        showTranscript: f.showTranscript,
        items: f.items.map((i) => ({
          ...kept(i.id),
          kind: i.kind,
          prompt: doc(i.prompt),
          ...(i.kind === 'choice'
            ? { options: i.options.map(optionInput) }
            : { accepted: lines(i.accepted) }),
        })),
        ...comparison,
      };
    case 'writing':
      return {
        ...base,
        ...(f.rubricId ? { rubricId: f.rubricId } : {}),
        ...(f.maxWords ? { maxWords: Number(f.maxWords) } : {}),
      };
    case 'speaking':
      return {
        ...base,
        ...(f.rubricId ? { rubricId: f.rubricId } : {}),
        maxSeconds: Number(f.maxSeconds),
      };
    default:
      return { ...base, ...(f.maxWords ? { maxWords: Number(f.maxWords) } : {}) };
  }
}

function acceptedProblem(text: string, where: string): string | null {
  const list = lines(text);
  if (list.length === 0) return `${where}: give at least one accepted answer.`;
  if (list.length > MAX_ACCEPTED) return `${where}: at most ${MAX_ACCEPTED} accepted answers.`;
  if (list.some((a) => a.length > 200))
    return `${where}: an accepted answer is at most 200 characters.`;
  return null;
}
function optionProblems(options: OptionRow[], where: string, one: boolean): string[] {
  const out: string[] = [];
  if (options.length < 2) out.push(`${where}: give at least two options.`);
  if (options.some((o) => !o.text.trim())) out.push(`${where}: every option needs text.`);
  const right = options.filter((o) => o.correct).length;
  if (one && right !== 1) out.push(`${where}: mark exactly one option as correct.`);
  if (!one && right < 1) out.push(`${where}: mark at least one option as correct.`);
  return out;
}

/** What still has to be done before the question can be saved. Empty: it can be. The server checks everything again. */
export function problemsOf(f: Form): string[] {
  const out: string[] = [];
  const add = (p: string | null) => {
    if (p) out.push(p);
  };
  if (f.stem === null || plainText(f.stem).trim() === '') out.push('Write the question text.');
  if (f.images.some((i) => !i.alt.trim())) out.push('Describe every image.');
  switch (f.type) {
    case 'single_choice':
      out.push(...optionProblems(f.options, 'Options', true));
      break;
    case 'multiple_choice':
      out.push(...optionProblems(f.options, 'Options', false));
      break;
    case 'numeric': {
      if (!f.numValue.trim() || !Number.isFinite(num(f.numValue)))
        out.push('Give the correct number, such as 12 or 3.5.');
      const t = num(f.numTolerance || '0');
      if (!Number.isFinite(t) || t < 0) out.push('The tolerance is a number, 0 or more.');
      else if (f.numMode === 'percent' && t > 100)
        out.push('A percentage tolerance is at most 100.');
      break;
    }
    case 'short_answer':
      if (f.shortMode === 'auto') add(acceptedProblem(f.accepted, 'Short answer'));
      break;
    case 'matching':
      if (f.pairs.length < 2) out.push('Give at least two pairs.');
      if (f.pairs.some((p) => !p.left.trim() || !p.right.trim()))
        out.push('Fill in both sides of every pair.');
      if (f.distractors.some((d) => !d.text.trim()))
        out.push('Fill in or remove the extra choices.');
      break;
    case 'ordering':
      if (f.sequence.length < 2) out.push('Give at least two steps to put in order.');
      if (f.sequence.some((s) => !s.text.trim())) out.push('Every step needs text.');
      break;
    case 'fill_blank':
      f.blanks.forEach((b, i) => {
        add(acceptedProblem(b.accepted, `Blank ${i + 1}`));
      });
      break;
    case 'listening':
      if (!f.audio) out.push('Add the audio the learner listens to.');
      if (f.maxPlays && !(Number(f.maxPlays) >= 1 && Number(f.maxPlays) <= MAX_AUDIO_PLAYS))
        out.push(`The number of plays is 1 to ${MAX_AUDIO_PLAYS}, or empty for no limit.`);
      if (f.showTranscript && !f.transcript.trim())
        out.push('Write the transcript the learner can open, or untick showing it.');
      f.items.forEach((item, i) => {
        const where = `Part ${i + 1}`;
        if (!item.prompt.trim()) out.push(`${where}: write what is asked.`);
        if (item.kind === 'choice') out.push(...optionProblems(item.options, where, false));
        else add(acceptedProblem(item.accepted, where));
      });
      break;
    case 'writing':
    case 'speaking': {
      if (!f.rubricId)
        out.push('Choose a rubric, or create one: it says how the answer is marked.');
      if (f.type === 'speaking') {
        const s = Number(f.maxSeconds);
        if (!Number.isInteger(s) || s < SPEAKING_SECONDS.min || s > SPEAKING_SECONDS.max)
          out.push(
            `The longest recording is ${SPEAKING_SECONDS.min} to ${SPEAKING_SECONDS.max} seconds.`,
          );
      }
      break;
    }
    default:
      break;
  }
  if (f.maxWords && (Number(f.maxWords) < 1 || Number(f.maxWords) > 5000))
    out.push('The word guide is 1 to 5000.');
  return out;
}

/**
 * The question as a learner's paper would carry it: no correct answers, and choices whose authoring order would give the answer away are
 * shown sorted by their words (the server sorts them by a random id).
 */
export function toPreview(
  f: Form,
  criteria: AttemptQuestion['criteria'] | undefined,
): AttemptQuestion {
  const withId = (id: string | undefined, k: string) => id ?? k;
  const byText = <T extends { text: unknown }>(list: T[]) =>
    [...list].sort((a, b) => plainText(a.text).localeCompare(plainText(b.text)));
  const choice = (o: OptionRow) => ({ id: withId(o.id, o.k), text: doc(o.text) });
  const base: AttemptQuestion = {
    position: 1,
    type: f.type,
    points: 1,
    stem: (f.stem ?? { type: 'doc', content: [] }) as Doc,
    images: f.images,
    maxWords: f.maxWords ? Number(f.maxWords) : null,
    options: [],
    answer: null,
    rev: 0,
    flagged: false,
  };
  switch (f.type) {
    case 'single_choice':
    case 'multiple_choice':
      return { ...base, options: f.options.map(choice) };
    case 'true_false':
      return {
        ...base,
        options: [
          { id: 'true', text: doc('True') },
          { id: 'false', text: doc('False') },
        ],
      };
    case 'matching':
      return {
        ...base,
        options: f.pairs.map((p) => ({ id: withId(p.id, p.k), text: doc(p.left) })),
        targets: byText([
          ...f.pairs.map((p) => ({ id: withId(p.targetId, `${p.k}-t`), text: doc(p.right) })),
          ...f.distractors.map((d) => ({ id: withId(d.id, d.k), text: doc(d.text) })),
        ]),
      };
    case 'ordering':
      return {
        ...base,
        options: byText(f.sequence.map((s) => ({ id: withId(s.id, s.k), text: doc(s.text) }))),
      };
    case 'fill_blank':
      return {
        ...base,
        blanks: f.blanks.map((b) => ({ id: withId(b.id, b.k), label: b.label.trim() })),
      };
    case 'listening':
      return {
        ...base,
        ...(f.audio ? { audio: { fileId: f.audio.fileId } } : {}),
        ...(Number(f.maxPlays) ? { maxPlays: Number(f.maxPlays) } : {}),
        ...(f.showTranscript && f.transcript.trim() ? { transcript: f.transcript.trim() } : {}),
        items: f.items.map((i) => ({
          id: withId(i.id, i.k),
          kind: i.kind,
          prompt: doc(i.prompt),
          ...(i.kind === 'choice' ? { options: i.options.map(choice) } : {}),
        })),
      };
    case 'speaking':
      return {
        ...base,
        maxSeconds: Number(f.maxSeconds) || 120,
        ...(criteria ? { criteria } : {}),
      };
    case 'writing':
      return { ...base, ...(criteria ? { criteria } : {}) };
    default:
      return base;
  }
}
