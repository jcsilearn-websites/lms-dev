import type { AttemptDto } from '@lms/backend/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { recordingUploads } from '../src/features/assessments/exam/types/recordingUploads';
import { OFFERING_ID } from './courses-fixtures';
import { renderApp } from './render';
import { API, memberMe, mockSignedIn, server } from './server';

// Recording safety on the exam screen: handing in while a spoken answer is still on its way waits for it, and a limited
// listening prompt is played through the server's count. What survives a reload is in recording-uploads.test.ts and the E2E suite.

const base = `${API}/offerings/${OFFERING_ID}`;
const doc = (t: string) => ({
  type: 'doc' as const,
  content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }],
});

type Question = AttemptDto['questions'][number];
const question = (over: Partial<Question>): Question => ({
  position: 1,
  type: 'speaking',
  points: 5,
  stem: doc('Say something.'),
  images: [],
  maxWords: null,
  options: [],
  answer: null,
  rev: 0,
  flagged: false,
  ...over,
});

let n = 0;
/** a new attempt id for every test: the upload store lives as long as the module */
function mockExam(q: Question) {
  n += 1;
  const attemptId = `0a000000-0000-7000-8000-0000000000c${n}`;
  const submits: number[] = [];
  server.use(
    http.get(`${base}/attempts/${attemptId}`, () =>
      HttpResponse.json({
        attempt: {
          id: attemptId,
          itemId: '0a000000-0000-7000-8000-0000000000b1',
          title: 'Speaking test',
          kind: 'exam',
          attemptNo: 1,
          status: 'in_progress',
          startedAt: new Date().toISOString(),
          deadlineAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          serverNow: new Date().toISOString(),
          submittedAt: null,
        },
        questions: [q],
      } satisfies AttemptDto),
    ),
    http.put(`${base}/attempts/${attemptId}/answers`, () =>
      HttpResponse.json({
        result: 'ok',
        applied: 1,
        stale: [],
        serverNow: null,
        deadlineAt: null,
      }),
    ),
    http.post(`${base}/attempts/${attemptId}/submit`, () => {
      submits.push(1);
      return HttpResponse.json({ status: 'submitted', submittedAt: new Date().toISOString() });
    }),
    http.get(`${base}/attempts/${attemptId}/result`, () =>
      HttpResponse.json({
        result: 'not_released',
        attempt: {
          id: attemptId,
          attemptNo: 1,
          status: 'submitted',
          submittedAt: new Date().toISOString(),
        },
        questions: [],
      }),
    ),
  );
  const open = () => renderApp(`/offerings/${OFFERING_ID}/attempts/${attemptId}/take`);
  return { attemptId, submits, open };
}

const take = (attemptId: string) => ({
  offeringId: OFFERING_ID,
  attemptId,
  position: 1,
  blob: new Blob(['abc']),
  contentType: 'audio/webm' as const,
});

beforeEach(() => {
  localStorage.clear();
  mockSignedIn(memberMe);
});

describe('handing in while a recording is uploading', () => {
  it('blocks with a plain message, and submits only once the server has the recording', async () => {
    const { attemptId, submits, open } = mockExam(question({}));
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    server.use(
      http.post(`${base}/attempts/${attemptId}/recordings`, () =>
        HttpResponse.json({ recordingId: 'r1', status: 'pending', upload: null, maxSeconds: 60 }),
      ),
      http.post(`${base}/attempts/${attemptId}/recordings/r1/confirm`, async () => {
        await gate;
        return HttpResponse.json({ recordingId: 'r1', status: 'ready', durationSeconds: 3 });
      }),
    );
    const { user } = open();
    await screen.findByText('Say something.');
    recordingUploads.start(take(attemptId));

    // leaving the page now would lose the upload
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Hand in exam' }));
    await user.click(await screen.findByRole('button', { name: 'Submit now' }));
    const waiting = await screen.findByRole('dialog', {
      name: 'Your recording is still uploading',
    });
    expect(
      within(waiting).getByText('Your recording is still uploading, please stay on this page.'),
    ).toBeInTheDocument();
    expect(submits).toEqual([]);
    release();
    await waitFor(() => expect(submits).toEqual([1]), { timeout: 3000 });
    const after = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it('does not hand in when the recording cannot be saved: the learner chooses', async () => {
    const { attemptId, submits, open } = mockExam(question({}));
    server.use(
      http.post(`${base}/attempts/${attemptId}/recordings`, () =>
        HttpResponse.json(
          { error: { code: 'too_many_takes', message: 'No more takes', requestId: 'x' } },
          { status: 409 },
        ),
      ),
    );
    const { user } = open();
    await screen.findByText('Say something.');
    recordingUploads.start(take(attemptId));
    await user.click(screen.getByRole('button', { name: 'Hand in exam' }));
    await user.click(await screen.findByRole('button', { name: 'Submit now' }));
    const stuck = await screen.findByRole('dialog', { name: 'Your recording was not saved' });
    expect(within(stuck).getByText(/Nothing has been handed in yet/)).toBeInTheDocument();
    expect(submits).toEqual([]);
    await user.click(within(stuck).getByRole('button', { name: 'Hand in without it' }));
    await waitFor(() => expect(submits).toEqual([1]));
  });
});

describe('a limited listening prompt', () => {
  const listening = (over: Partial<Question>) =>
    question({
      type: 'listening',
      stem: doc('Listen.'),
      audio: { fileId: '0a000000-0000-7000-8000-0000000000f1' },
      items: [],
      ...over,
    });

  it('is played through the count of the server, with no position bar, and opens its transcript', async () => {
    const { attemptId, open } = mockExam(
      listening({ maxPlays: 2, playsUsed: 1, transcript: 'Gate twelve' }),
    );
    const asked: number[] = [];
    server.use(
      http.post(`${base}/attempts/${attemptId}/questions/1/plays`, () => {
        asked.push(1);
        return HttpResponse.json({
          url: '/storage/a.wav',
          expiresAt: new Date().toISOString(),
          playsUsed: 2,
          maxPlays: 2,
        });
      }),
    );
    const { user } = open();
    expect(await screen.findByText('1 time left.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Audio for this question')).not.toBeInTheDocument();
    expect(screen.queryByText('Gate twelve')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show transcript' }));
    expect(screen.getByText('Gate twelve')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Play the audio' }));
    const player = await screen.findByLabelText('Audio for this question');
    expect(player).not.toHaveAttribute('controls');
    expect(screen.getByText('No plays left.')).toBeInTheDocument();
    expect(asked).toEqual([1]);
  });

  it('offers no play when they are used up', async () => {
    const { open } = mockExam(listening({ maxPlays: 1, playsUsed: 1 }));
    open();
    expect(await screen.findByRole('button', { name: 'Play the audio' })).toBeDisabled();
    expect(screen.getByText('No plays left.')).toBeInTheDocument();
  });
});
