import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { QuestionDto } from '@lms/backend/contracts';
import { describe, expect, it } from 'vitest';
import {
  AUDIO_EXTENSIONS,
  AUDIO_MAX_MB,
  AUDIO_MAX_MINUTES,
  blankForm,
  doc,
  type Form,
  fromQuestion,
  MAX_AUDIO_PLAYS,
  MAX_PARTS,
  MAX_TRANSCRIPT_CHARS,
  problemsOf,
  type QuestionKind,
  SPEAKING_SECONDS,
  toInput,
  toPreview,
} from '../src/features/assessments/bank/editor/model';
import { TYPE_LABEL } from '../src/features/assessments/labels';

// The question editor's model: what each type sends, what is missing, what the preview may show. The screens are walked through in
// e2e/specs/23-question-editor.spec.ts.

function first<T>(list: T[]): T {
  const [x] = list;
  if (x === undefined) throw new Error('an empty list');
  return x;
}

const filled = (type: QuestionKind): Form => {
  const f = blankForm(type);
  f.stem = doc('Question text');
  f.options.forEach((o, i) => {
    o.text = `Option ${i}`;
  });
  f.numValue = '9,8';
  f.accepted = 'Paris\nCity of Paris';
  f.pairs.forEach((p, i) => {
    p.left = `Left ${i}`;
    p.right = `Right ${i}`;
  });
  f.sequence.forEach((s, i) => {
    s.text = `Step ${i + 1}`;
  });
  first(f.blanks).accepted = 'last\n most recently ';
  f.audio = { fileId: '0190f000-0000-7000-8000-000000000001', name: 'a.wav' };
  first(f.items).prompt = 'What did you hear?';
  first(f.items).options.forEach((o, i) => {
    o.text = `Sound ${i}`;
  });
  f.rubricId = '0190f000-0000-7000-8000-000000000002';
  return f;
};

describe('the question editor', () => {
  it('can author every question type the server knows', () => {
    const contract = readFileSync(resolve('../backend/src/contracts/questions.ts'), 'utf8');
    const list = /QUESTION_TYPES = \[([^\]]+)\]/.exec(contract)?.[1] ?? '';
    const server = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(Object.keys(TYPE_LABEL).sort()).toEqual([...server].sort());
  });

  it('says nothing is missing for a filled form of every type', () => {
    for (const type of Object.keys(TYPE_LABEL) as QuestionKind[])
      expect(problemsOf(filled(type)), type).toEqual([]);
  });

  it('names what is missing in plain words', () => {
    expect(problemsOf(blankForm('matching'))).toContain('Fill in both sides of every pair.');
    expect(problemsOf(blankForm('listening'))).toContain('Add the audio the learner listens to.');
    expect(problemsOf(blankForm('writing'))).toContain(
      'Choose a rubric, or create one: it says how the answer is marked.',
    );
    expect(problemsOf(blankForm('speaking'))).toContain(
      'Choose a rubric, or create one: it says how the answer is marked.',
    );
    expect(problemsOf({ ...filled('speaking'), maxSeconds: '2' })).toEqual([
      'The longest recording is 5 to 600 seconds.',
    ]);
    expect(problemsOf({ ...filled('numeric'), numTolerance: '-1' })).toEqual([
      'The tolerance is a number, 0 or more.',
    ]);
    expect(problemsOf(blankForm('fill_blank'))).toContain(
      'Blank 1: give at least one accepted answer.',
    );
  });

  it('sends what each type needs, with the settings of the comparison', () => {
    expect(toInput(filled('fill_blank'))).toMatchObject({
      blanks: [{ accepted: ['last', 'most recently'] }],
      ignoreCase: true,
      collapseSpace: true,
    });
    expect(toInput({ ...filled('fill_blank'), ignoreCase: false }).ignoreCase).toBe(false);
    expect(toInput(filled('numeric')).numeric).toEqual({
      value: 9.8,
      tolerance: 0,
      mode: 'absolute',
    });
    expect(toInput(filled('listening'))).toMatchObject({
      audio: { fileId: '0190f000-0000-7000-8000-000000000001' },
      items: [{ kind: 'choice' }],
    });
    expect(toInput(filled('writing')).rubricId).toBe('0190f000-0000-7000-8000-000000000002');
    expect(toInput(filled('speaking')).maxSeconds).toBe(120);
  });

  it('sends a play limit and a transcript, and previews the transcript only when learners may open it', () => {
    const f = { ...filled('listening'), maxPlays: '2', transcript: ' Gate twelve ' };
    expect(toInput(f)).toMatchObject({
      maxPlays: 2,
      transcript: 'Gate twelve',
      showTranscript: false,
    });
    expect(toPreview(f, undefined)).toMatchObject({ maxPlays: 2 });
    expect(JSON.stringify(toPreview(f, undefined))).not.toContain('Gate twelve');
    expect(toPreview({ ...f, showTranscript: true }, undefined).transcript).toBe('Gate twelve');
    expect(toInput(filled('listening'))).not.toHaveProperty('maxPlays');
    expect(problemsOf({ ...f, maxPlays: '99' })).toEqual([
      'The number of plays is 1 to 10, or empty for no limit.',
    ]);
    expect(problemsOf({ ...filled('listening'), showTranscript: true })).toEqual([
      'Write the transcript the learner can open, or untick showing it.',
    ]);
  });

  it('keeps the ids of the parts through an edit', () => {
    const stored = {
      type: 'matching',
      difficulty: 'medium',
      stem: doc('Match'),
      options: [],
      images: [],
      partialCredit: true,
      trueIsCorrect: null,
      numeric: null,
      shortAnswer: null,
      maxWords: null,
      explanation: null,
      tags: [],
      pairs: [
        { id: 'aaaa', targetId: 'bbbb', left: doc('Stack'), right: doc('LIFO') },
        { id: 'cccc', targetId: 'dddd', left: doc('Queue'), right: doc('FIFO') },
      ],
      distractors: [{ id: 'eeee', text: doc('Heap') }],
    } as unknown as QuestionDto;
    const sent = toInput(fromQuestion(stored));
    expect(sent.pairs?.map((p) => [p.id, p.targetId])).toEqual([
      ['aaaa', 'bbbb'],
      ['cccc', 'dddd'],
    ]);
    expect(sent.distractors?.map((d) => d.id)).toEqual(['eeee']);
    expect(sent.partialCredit).toBe(true);
  });

  it('previews without any answer, and without the authoring order', () => {
    const ordering = filled('ordering');
    ordering.sequence.forEach((step, i) => {
      step.text = i === 0 ? 'Zebra first' : 'Apple second';
    });
    const p = toPreview(ordering, undefined);
    expect(JSON.stringify(p.options)).toMatch(/Apple[\s\S]*Zebra/);
    for (const type of Object.keys(TYPE_LABEL) as QuestionKind[]) {
      const sent = JSON.stringify(toPreview(filled(type), undefined));
      expect(sent, type).not.toContain('"correct"');
      expect(sent, type).not.toContain('"accepted"');
      expect(sent, type).not.toContain('Paris');
      expect(sent, type).not.toContain('most recently');
    }
  });

  it('states the limits the server really has', () => {
    const files = readFileSync(resolve('../backend/src/modules/files/files.service.ts'), 'utf8');
    expect(files).toContain(`MAX_PROMPT_SECONDS = ${AUDIO_MAX_MINUTES} * 60`);
    expect(files).toContain(`MAX_PROMPT_BYTES = ${AUDIO_MAX_MB} * 1024 * 1024`);
    const audio = readFileSync(resolve('../backend/src/core/audio.ts'), 'utf8');
    const map = /AUDIO_EXTENSIONS[^{]*\{([^}]+)\}/.exec(audio)?.[1] ?? '';
    expect([...AUDIO_EXTENSIONS].sort()).toEqual(
      [...map.matchAll(/(\w+):/g)].map((m) => m[1]).sort(),
    );
    const contract = readFileSync(resolve('../backend/src/contracts/questions.ts'), 'utf8');
    expect(contract).toContain(`MAX_PARTS = ${MAX_PARTS};`);
    expect(contract).toContain(`MIN_SPEAKING_SECONDS = ${SPEAKING_SECONDS.min};`);
    expect(contract).toContain(`MAX_SPEAKING_SECONDS = ${SPEAKING_SECONDS.max};`);
    expect(contract).toContain(`MAX_AUDIO_PLAYS = ${MAX_AUDIO_PLAYS};`);
    expect(contract).toContain(`MAX_TRANSCRIPT_CHARS = ${MAX_TRANSCRIPT_CHARS};`);
  });
});
