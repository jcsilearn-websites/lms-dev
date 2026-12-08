import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type {
  BulkImportDto,
  CohortAnalytics,
  ReviewQueue,
  ScriptDto,
  TeachingOptions,
} from '@lms/backend/contracts';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  IMPORT_MAX_CELL,
  IMPORT_MAX_MB,
  IMPORT_MAX_ROWS,
  IMPORT_UPLOADS_PER_MINUTE,
} from '../src/features/trainer/ImportPage';
import { renderApp } from './render';
import { API, errorBody, memberMe, mockSignedIn, server } from './server';

// The trainer's screens: the queue and its filters, a rubric that must be complete before it is saved, numbers that are withheld
// below five learners, and an import that cannot be confirmed while a row is wrong.

const id = (n: number) => `00000000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const AT = '2027-03-01T09:00:00.000Z';
const options: TeachingOptions = {
  batches: [{ batchId: id(1), name: 'Batch A', programId: id(2), programTitle: 'Readiness' }],
  assessments: [],
};
const queue: ReviewQueue = {
  items: [
    {
      attemptId: id(3),
      offeringId: id(4),
      itemId: id(5),
      title: 'Spoken test',
      courseTitle: 'Communication',
      learnerName: 'Asha',
      attemptNo: 1,
      submittedAt: AT,
      pendingManual: 1,
    },
  ],
  nextCursor: null,
};

describe('the grading queue', () => {
  it('lists what waits and asks again with the chosen batch', async () => {
    mockSignedIn(memberMe);
    const asked: string[] = [];
    server.use(
      http.get(`${API}/me/teaching-options`, () => HttpResponse.json(options)),
      http.get(`${API}/me/grading-queue`, ({ request }) => {
        asked.push(new URL(request.url).search);
        return HttpResponse.json(queue);
      }),
    );
    renderApp('/trainer');
    expect(await screen.findByText('Asha')).toBeInTheDocument();
    expect(screen.getByText('1 to grade')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Batch'), id(1));
    await waitFor(() => expect(asked.at(-1)).toContain(`batchId=${id(1)}`));
  });

  it('shows the error with a way to try again', async () => {
    mockSignedIn(memberMe);
    server.use(
      http.get(`${API}/me/teaching-options`, () => HttpResponse.json(options)),
      http.get(`${API}/me/grading-queue`, () =>
        HttpResponse.json(errorBody('internal_error', 'Broken'), { status: 500 }),
      ),
    );
    renderApp('/trainer');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('one attempt', () => {
  it('saves a rubric only when every criterion has a level, and sends the levels, not a mark', async () => {
    mockSignedIn(memberMe);
    const level = (n: string) => ({ id: n, title: n, points: 2 });
    const script = {
      attempt: { learnerName: 'Asha', attemptNo: 1, score: null, maxScore: 4 },
      feedback: null,
      events: [],
      questions: [
        {
          position: 1,
          questionId: id(6),
          type: 'writing',
          points: 4,
          dropped: false,
          stem: { type: 'doc', content: [] },
          options: [],
          images: [],
          answer: { t: 'Dear colleague, please look.' },
          key: null,
          score: null,
          state: 'pending',
          feedback: null,
          spentSeconds: 10,
          criteria: [
            { id: 'c1', title: 'Clarity', levels: [level('Clear')] },
            { id: 'c2', title: 'Tone', levels: [level('Polite')] },
          ],
        },
      ],
    } as unknown as ScriptDto;
    let sent: unknown;
    server.use(
      http.get(`${API}/offerings/${id(4)}/attempts/${id(3)}/grading`, () =>
        HttpResponse.json(script),
      ),
      http.put(
        `${API}/offerings/${id(4)}/attempts/${id(3)}/questions/1/grade`,
        async ({ request }) => {
          sent = await request.json();
          return HttpResponse.json({ attemptStatus: 'graded', pendingManual: 0, score: 4 });
        },
      ),
    );
    renderApp(`/trainer/attempts/${id(4)}/${id(3)}`);
    const save = await screen.findByRole('button', { name: 'Save the grade' });
    expect(screen.getByText('4 words')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /Clear/ }));
    expect(save).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: /Polite/ }));
    await userEvent.click(save);
    await waitFor(() =>
      expect(sent).toEqual({ rubric: { c1: 'Clear', c2: 'Polite' }, feedback: null }),
    );
  });
});

describe('batch numbers', () => {
  const base: CohortAnalytics = {
    programId: id(2),
    batchId: id(1),
    asOf: AT,
    learners: 3,
    suppressed: true,
    updating: false,
    summary: null,
    items: [],
    skills: [],
  };
  it('explains the five-learner minimum instead of drawing empty charts', async () => {
    mockSignedIn(memberMe);
    server.use(
      http.get(`${API}/me/teaching-options`, () => HttpResponse.json(options)),
      http.get(`${API}/training-batches/${id(1)}/analytics`, () => HttpResponse.json(base)),
    );
    renderApp('/trainer/batches');
    expect(await screen.findByText('Too few learners to show numbers')).toBeInTheDocument();
    expect(screen.getByText(/3 learners · As of/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('the large import', () => {
  const imp: BulkImportDto = {
    id: id(7),
    courseId: id(8),
    fileName: 'q.csv',
    format: 'csv',
    status: 'validated',
    totalRows: 2,
    processedRows: 2,
    invalidRows: 1,
    createdCount: 0,
    duplicateOf: null,
    failure: null,
    createdAt: AT,
  };
  const B = `${API}/courses/${id(8)}/question-bulk-imports/${id(7)}`;

  it('shows each bad row and offers no confirm', async () => {
    mockSignedIn(memberMe);
    server.use(
      http.get(B, () => HttpResponse.json(imp)),
      http.get(`${B}/errors`, () =>
        HttpResponse.json({
          items: [{ rowNo: 2, errors: [{ column: 'correct', message: 'is not an option' }] }],
          nextAfter: null,
        }),
      ),
    );
    renderApp(`/trainer/import/${id(8)}/${id(7)}`);
    expect(await screen.findByText('is not an option', { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add / })).toBeNull();
  });

  it('states the limits the server enforces', () => {
    // vitest runs in the frontend package
    const read = (p: string) =>
      readFileSync(resolve('../backend/src/modules/questions', p), 'utf8');
    const bulk = read('questions.bulk.ts');
    expect(bulk).toContain(`MAX_BULK_ROWS = ${IMPORT_MAX_ROWS};`);
    expect(bulk).toContain(`MAX_BULK_BYTES = ${IMPORT_MAX_MB} * 1024 * 1024;`);
    expect(read('questions.routes.ts')).toContain(`max: ${IMPORT_UPLOADS_PER_MINUTE},`);
    expect(read('questions.csv.ts')).toContain(`MAX_CELL = ${IMPORT_MAX_CELL};`);
  });
});
