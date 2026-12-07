import { randomUUID } from 'node:crypto';
import type { Browser } from './runtime';

// The practice set of the demo: one question of each newer type (matching, ordering, fill-in, listening, writing, speaking), and two
// classmates who handed it in, so that a trainer has answers waiting for a grade. Everything through the real routes.

const para = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

/** One second of a quiet tone: 8 kHz, 16 bit, mono. */
export function toneWav(seconds = 1, hz = 440): Buffer {
  const rate = 8000;
  const samples = Math.round(rate * seconds);
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    b.writeInt16LE(Math.round(4000 * Math.sin((2 * Math.PI * hz * i) / rate)), 44 + i * 2);
  return b;
}

async function putBytes(
  browser: Browser,
  upload: { url: string; headers: Record<string, string> },
  bytes: Buffer,
) {
  const target = new URL(upload.url, 'http://upload.local');
  const put = await browser.send('PUT', `${target.pathname}${target.search}`, bytes, {
    ...upload.headers,
    'content-length': String(bytes.length),
  });
  if (put.status >= 300) throw new Error(`file upload failed: ${put.status}`);
}

export const PRACTICE_TITLE = 'Practice: communication skills';

export async function seedPractice(args: {
  teacher: Browser;
  courseId: string;
  offeringId: string;
  moduleId: string;
  rubricId: string;
}): Promise<string> {
  const { teacher, courseId, offeringId, rubricId } = args;
  const O = `/offerings/${offeringId}`;
  const bytes = toneWav();
  const up = await teacher.post(`/courses/${courseId}/files`, {
    name: 'announcement.wav',
    size: bytes.length,
  });
  await putBytes(teacher, up.upload, bytes);
  await teacher.post(`/files/${up.file.id}/confirm`);

  const questions = [
    {
      type: 'matching',
      stem: para('Match each structure with how it gives items back.'),
      pairs: [
        { left: para('Stack'), right: para('Last in, first out') },
        { left: para('Queue'), right: para('First in, first out') },
      ],
      distractors: [{ text: para('Smallest first') }],
    },
    {
      type: 'ordering',
      stem: para('Put the steps of a clear answer in order.'),
      sequence: [
        { text: para('Say what you were asked') },
        { text: para('Give your answer') },
        { text: para('Explain why') },
      ],
    },
    {
      type: 'fill_blank',
      stem: para('Complete the sentence.'),
      blanks: [
        { label: 'A stack removes the item added ___', accepted: ['last', 'most recently'] },
      ],
    },
    {
      type: 'listening',
      stem: para('Listen to the recording, then answer.'),
      audio: { fileId: up.file.id },
      items: [
        {
          kind: 'choice',
          prompt: para('What did you hear?'),
          options: [
            { text: para('A tone'), correct: true },
            { text: para('Speech'), correct: false },
          ],
        },
      ],
    },
    {
      type: 'writing',
      stem: para('Write a short note asking a colleague to review your code.'),
      rubricId,
      maxWords: 80,
    },
    {
      type: 'speaking',
      stem: para('Introduce yourself in a few sentences.'),
      rubricId,
      maxSeconds: 60,
    },
  ];
  const slots: { kind: 'fixed'; questionId: string; points: number }[] = [];
  for (const q of questions) {
    const made = await teacher.post(`/courses/${courseId}/questions`, {
      difficulty: 'medium',
      tags: ['practice'],
      ...q,
    });
    slots.push({ kind: 'fixed', questionId: made.id, points: 2 });
  }
  const item = await teacher.post(`${O}/modules/${args.moduleId}/items`, {
    kind: 'assessment',
    title: PRACTICE_TITLE,
    published: true,
    required: false,
  });
  await teacher.put(`${O}/items/${item.id}/assessment`, {
    kind: 'practice',
    attemptsAllowed: 20,
    resultsVisibility: 'immediate',
    answersVisibility: 'never',
  });
  await teacher.put(`${O}/items/${item.id}/assessment/slots`, { slots });
  return item.id as string;
}

/** A classmate writes and speaks, then hands in: the attempt waits for a person. */
export async function handInPractice(learner: Browser, offeringId: string, itemId: string) {
  const O = `/offerings/${offeringId}`;
  const started = await learner.post(`${O}/items/${itemId}/attempts`);
  const A = `${O}/attempts/${started.attemptId}`;
  const paper = await learner.get(A);
  const answers: unknown[] = [];
  for (const q of paper.questions as { position: number; type: string }[]) {
    let answer: unknown = null;
    if (q.type === 'writing')
      answer = { t: 'Could you review my queue code this week? I am unsure about the empty case.' };
    if (q.type === 'speaking') {
      const bytes = toneWav(2, 330);
      const begun = await learner.post(`${A}/recordings`, {
        position: q.position,
        requestKey: randomUUID(),
        contentType: 'audio/wav',
        size: bytes.length,
      });
      await putBytes(learner, begun.upload, bytes);
      await learner.post(`${A}/recordings/${begun.recordingId}/confirm`);
      answer = { r: begun.recordingId };
    }
    if (answer) answers.push({ position: q.position, answer, rev: 1, at: Date.now() });
  }
  await learner.put(`${A}/answers`, { answers, events: [] });
  await learner.post(`${A}/submit`);
}
