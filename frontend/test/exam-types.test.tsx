import type { AttemptDto, AttemptQuestion, ResultDto, SaveRequest } from '@lms/backend/contracts';
import { screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isAnswered } from '../src/features/assessments/exam/examState';
import { OFFERING_ID } from './courses-fixtures';
import { renderApp } from './render';
import { API, memberMe, mockSignedIn, server } from './server';

// The newer question types in the exam: each is answered with the keyboard or a tap and saved in the shape the server scores;
// the recorder explains why it cannot record; a result waiting for a person says "Pending review" and never shows a zero.

const ATTEMPT = '0c000000-0000-7000-8000-0000000000a1';
const AUDIO = '0c000000-0000-7000-8000-0000000000f1';
const base = `${API}/offerings/${OFFERING_ID}`;
const doc = (t: string) => ({
  type: 'doc' as const,
  content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }],
});
const question = (position: number, type: string, over: Partial<AttemptQuestion> = {}) => ({
  position,
  type,
  points: 2,
  stem: doc(`Stem of ${type}`),
  images: [],
  maxWords: null,
  options: [],
  answer: null,
  rev: 0,
  flagged: false,
  ...over,
});
const options = [
  { id: 'o1', text: doc('First') },
  { id: 'o2', text: doc('Second') },
];
const paper: AttemptDto = {
  attempt: {
    id: ATTEMPT,
    itemId: '0c000000-0000-7000-8000-0000000000b1',
    title: 'Mixed',
    kind: 'practice',
    attemptNo: 1,
    status: 'in_progress',
    startedAt: new Date().toISOString(),
    deadlineAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    serverNow: new Date().toISOString(),
    submittedAt: null,
  },
  questions: [
    question(1, 'matching', {
      options,
      targets: [
        { id: 't1', text: doc('Alpha') },
        { id: 't2', text: doc('Beta') },
      ],
    }),
    question(2, 'ordering', { options }),
    question(3, 'fill_blank', { blanks: [{ id: 'b1', label: 'Capital' }] }),
    question(4, 'listening', {
      audio: { fileId: AUDIO },
      items: [{ id: 'i1', kind: 'text', prompt: doc('What did you hear?') }],
    }),
    question(5, 'writing', {
      maxWords: 100,
      criteria: [{ id: 'c1', title: 'Clarity', levels: [{ id: 'l1', title: 'Clear', points: 2 }] }],
    }),
    question(6, 'speaking', { maxSeconds: 90 }),
  ],
};

function mockExam() {
  const saves: SaveRequest[] = [];
  server.use(
    http.get(`${base}/attempts/${ATTEMPT}`, () => HttpResponse.json(paper)),
    http.put(`${base}/attempts/${ATTEMPT}/answers`, async ({ request }) => {
      saves.push((await request.json()) as SaveRequest);
      return HttpResponse.json({
        result: 'ok',
        applied: 1,
        stale: [],
        serverNow: null,
        deadlineAt: null,
      });
    }),
    http.get(`${base}/attempts/${ATTEMPT}/files/${AUDIO}`, () =>
      HttpResponse.json({ url: '/audio.webm', expiresAt: new Date().toISOString() }),
    ),
  );
  const last = (position: number) =>
    saves
      .flatMap((s) => s.answers)
      .filter((a) => a.position === position)
      .at(-1)?.answer;
  return { last };
}

beforeEach(() => {
  localStorage.clear();
  mockSignedIn(memberMe);
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'mediaDevices');
});

describe('what counts as answered', () => {
  it('needs something in the shape of the type', () => {
    expect(isAnswered({ type: 'matching', answer: { m: {} } })).toBe(false);
    expect(isAnswered({ type: 'matching', answer: { m: { o1: 't1' } } })).toBe(true);
    expect(isAnswered({ type: 'ordering', answer: { s: ['o1'] } })).toBe(true);
    expect(isAnswered({ type: 'fill_blank', answer: { b: { b1: ' ' } } })).toBe(false);
    expect(isAnswered({ type: 'listening', answer: { i: { i1: { o: [] } } } })).toBe(false);
    expect(isAnswered({ type: 'listening', answer: { i: { i1: { t: 'a' } } } })).toBe(true);
    expect(isAnswered({ type: 'writing', answer: { t: 'words' } })).toBe(true);
    expect(isAnswered({ type: 'speaking', answer: {} })).toBe(false);
  });
});

describe('answering the newer types', () => {
  it('matches, orders, fills, listens and writes, saving each in the server’s shape', async () => {
    const { last } = mockExam();
    const { user } = renderApp(`/offerings/${OFFERING_ID}/attempts/${ATTEMPT}/take`);
    const next = () => user.click(screen.getByRole('button', { name: /Save and next question/ }));

    await user.selectOptions(await screen.findByLabelText('Match for item 1: First'), 't2');
    await next();
    await waitFor(() => expect(last(1)).toEqual({ m: { o1: 't2' } }));

    await user.click(await screen.findByRole('button', { name: 'Move down: First' }));
    expect(screen.getByText('Moved to position 2 of 2')).toBeInTheDocument();
    await next();
    await waitFor(() => expect(last(2)).toEqual({ s: ['o2', 'o1'] }));

    await user.type(await screen.findByLabelText('Capital'), 'Paris');
    await next();
    await waitFor(() => expect(last(3)).toEqual({ b: { b1: 'Paris' } }));

    const audio = await screen.findByLabelText('Audio for this question');
    expect(audio).not.toHaveAttribute('autoplay');
    expect(audio).toHaveAttribute('controls');
    await user.type(screen.getByLabelText('Your answer to part 1'), 'rain');
    await next();
    await waitFor(() => expect(last(4)).toEqual({ i: { i1: { t: 'rain' } } }));

    expect(await screen.findByText('How this is marked')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Your answer'), 'two words');
    expect(screen.getByText(/2 words · about 100 expected/)).toBeInTheDocument();
    await next();
    await waitFor(() => expect(last(5)).toEqual({ t: 'two words' }));

    // jsdom has no recorder: the learner is told so in words
    expect(await screen.findByText(/up to 1:30 minutes, at most 10 MB/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Record' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This browser cannot record sound');
  });

  it('says what to do when the microphone is refused', async () => {
    mockExam();
    vi.stubGlobal('MediaRecorder', { isTypeSupported: () => true });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () =>
          Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })),
      },
    });
    const { user } = renderApp(`/offerings/${OFFERING_ID}/attempts/${ATTEMPT}/take`);
    await user.click(await screen.findByRole('button', { name: 'Question 6, unanswered' }));
    await user.click(await screen.findByRole('button', { name: 'Record' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The microphone is blocked');
  });
});

describe('a result waiting for a person', () => {
  it('says Pending review and shows no score', async () => {
    const result: ResultDto = {
      result: 'ok',
      attempt: {
        id: ATTEMPT,
        itemId: paper.attempt.itemId,
        attemptNo: 1,
        status: 'submitted',
        submittedAt: new Date().toISOString(),
        feedback: null,
        pendingGrading: true,
        score: null,
        maxScore: null,
        percent: null,
        passed: null,
        answersShown: false,
      },
      questions: [
        {
          position: 1,
          type: 'speaking',
          points: 5,
          dropped: false,
          stem: doc('Introduce yourself'),
          images: [],
          options: [],
          answer: { r: '0c000000-0000-7000-8000-0000000000c1' },
          score: null,
          pendingGrading: true,
          feedback: null,
        },
        {
          position: 2,
          type: 'ordering',
          points: 2,
          dropped: false,
          stem: doc('Order these'),
          images: [],
          options,
          answer: { s: ['o2', 'o1'] },
          score: 0,
          pendingGrading: false,
          feedback: null,
        },
      ],
    };
    server.use(http.get(`${base}/attempts/${ATTEMPT}/result`, () => HttpResponse.json(result)));
    renderApp(`/offerings/${OFFERING_ID}/attempts/${ATTEMPT}/result`);
    expect(await screen.findByText('Pending review.')).toBeInTheDocument();
    expect(screen.queryByTestId('score')).not.toBeInTheDocument();
    expect(screen.getByText('Pending review')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Listen to the saved recording' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Your order')).toBeInTheDocument();
  });
});
