import type {
  AilabStatus,
  DataAttemptResponse,
  DataChallengeDetail,
  DataManagedChallenge,
  ProjectCheck,
} from '@lms/backend/contracts';
import { DATA_LIMITS } from '@lms/backend/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import { delay, HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { PROJECT_MAX_BYTES } from '../src/features/ailab/data.api';
import { dataMessage } from '../src/features/ailab/words';
import { ApiError } from '../src/shared/api/client';
import { renderApp } from './render';
import { API, adminMe, errorBody, memberMe, mockSignedIn, server } from './server';

// AI Skills Lab part 3: the data challenge, the project check and the staff page. A learner sees only what the API sent: correct / not correct
// per question, never a value; a repeated click is ONE request with ONE key.

const learner = { ...memberMe, permissions: [...memberMe.permissions, 'ailab.use'] };
const staff = { ...adminMe, permissions: [...adminMe.permissions, 'ailab.use', 'ailab.manage'] };
const id = (n: number) => `00000000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const AT = '2027-03-01T09:00:00.000Z';
const QUESTIONS = [
  'net_revenue',
  'top_region',
  'month_revenue',
  'category_aov',
  'repeat_customers',
  'mom_growth',
];
const status = (over: Partial<AilabStatus> = {}): AilabStatus => ({
  enabled: true,
  canManage: false,
  dailyCallsPerMember: 60,
  callsUsedToday: 0,
  aiAvailable: true,
  ...over,
});
const detail = (over: Partial<DataChallengeDetail> = {}): DataChallengeDetail => ({
  id: id(1),
  key: 'retail-sales',
  title: 'Retail Sales Analysis',
  brief: 'Load the three files and answer the questions.',
  attemptsCap: 5,
  attemptsLeft: 5,
  bestScore: null,
  files: [{ name: 'orders.csv' }, { name: 'customers.csv' }, { name: 'products.csv' }],
  questions: QUESTIONS.map((q, n) => ({
    id: q,
    kind: q === 'top_region' ? ('text' as const) : ('number' as const),
    text: `Question text ${n + 1}`,
  })),
  hints: null,
  ...over,
});
const attempt = (
  over: Partial<DataAttemptResponse['attempt']> = {},
): DataAttemptResponse['attempt'] => ({
  id: id(60),
  correct: 4,
  total: 6,
  score: 67,
  perfect: false,
  results: QUESTIONS.map((q, n) => ({ id: q, correct: n < 4 })),
  createdAt: AT,
  ...over,
});
const check = (over: Partial<ProjectCheck> = {}): ProjectCheck => ({
  id: id(70),
  format: 'tmdl_pbir',
  score: 85,
  fileSha256: 'a'.repeat(64),
  createdAt: AT,
  report: {
    readable: true,
    reason: null,
    summary: {
      tables: 4,
      relationships: 3,
      measures: 4,
      pages: 2,
      visuals: 5,
      visualTypes: ['card'],
    },
    measures: [],
    criteria: [
      {
        id: 'slicer',
        group: 'report',
        label: 'At least 1 slicer',
        points: 5,
        passed: false,
        found: '0 slicer(s)',
        fix: 'Add a Slicer visual to a page.',
      },
      {
        id: 'measures',
        group: 'measures',
        label: 'At least 3 explicit measures',
        points: 10,
        passed: true,
        found: '4 measure(s)',
        fix: 'unused',
      },
    ],
  },
  ...over,
});

function mockData(
  over: { status?: AilabStatus; challenge?: DataChallengeDetail; me?: typeof learner } = {},
) {
  mockSignedIn(over.me ?? learner);
  const posts: { answers: Record<string, string>; requestKey: string }[] = [];
  server.use(
    http.get(`${API}/ailab/status`, () => HttpResponse.json(over.status ?? status())),
    http.get(`${API}/ailab/data/challenges`, () =>
      HttpResponse.json({
        items: [
          {
            id: id(1),
            key: 'retail-sales',
            title: 'Retail Sales Analysis',
            attemptsCap: 5,
            attemptsLeft: 5,
            bestScore: 80,
          },
        ],
      }),
    ),
    http.get(`${API}/ailab/data/challenges/${id(1)}`, () =>
      HttpResponse.json(over.challenge ?? detail()),
    ),
    http.get(`${API}/ailab/data/challenges/${id(1)}/attempts`, () =>
      HttpResponse.json({ items: [attempt()], attemptsLeft: 4 }),
    ),
    http.get(`${API}/ailab/data/challenges/${id(1)}/leaderboard`, () =>
      HttpResponse.json({
        total: 1,
        items: [{ rank: 1, name: 'Learner 1', score: 100, attempts: 1, me: false }],
        mine: null,
      }),
    ),
    http.get(`${API}/ailab/data/project-checks`, () => HttpResponse.json({ items: [] })),
  );
  return posts;
}

describe('the numbers and words', () => {
  it('states the same upload limit as the server', () => {
    expect(PROJECT_MAX_BYTES).toBe(DATA_LIMITS.projectUploadBytes);
  });
  it('never shows a raw error', () => {
    const e = (code: string, st: number) => new ApiError(st, code, 'internal text xyz');
    expect(dataMessage(e('attempts_exhausted', 409))).toMatch(/used all your attempts/);
    expect(dataMessage(e('file_too_large', 413))).toMatch(/larger than 5 MB/);
    expect(dataMessage(e('rate_limited', 429))).toMatch(/5 projects a minute/);
    expect(dataMessage(e('whatever', 500))).not.toMatch(/xyz/);
  });
});

describe('the home and the challenge list', () => {
  it('lists the challenge with the best score and opens it', async () => {
    mockData();
    const { user, router } = renderApp('/ailab/data');
    expect(await screen.findByRole('heading', { name: 'Power BI & Data Analytics' })).toBeTruthy();
    const score = await screen.findByText('80 of 100');
    expect(score.parentElement?.textContent).toBe('Best score80 of 100');
    await user.click(screen.getByRole('link', { name: /Open Retail Sales Analysis/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/ailab/data/${id(1)}`));
  });
  it('says the lab is off and shows no challenge', async () => {
    mockData({ status: status({ enabled: false }) });
    renderApp('/ailab/data');
    expect(await screen.findByText(/not switched on for your college/)).toBeTruthy();
  });
  it('says when the AI helper is down, and that this page does not need it', async () => {
    mockData({ status: status({ aiAvailable: false }) });
    renderApp('/ailab');
    expect(await screen.findByText(/AI helper is not available at the moment/)).toBeTruthy();
  });
});

describe('the challenge page', () => {
  it('shows the brief, the downloads and the questions', async () => {
    mockData();
    renderApp(`/ailab/data/${id(1)}`);
    expect(await screen.findByText(/Load the three files/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Download all three files/ })).toBeTruthy();
    for (const f of ['orders.csv', 'customers.csv', 'products.csv'])
      expect(screen.getByRole('button', { name: f })).toBeTruthy();
    expect(screen.getAllByRole('textbox')).toHaveLength(6);
    expect(screen.getByText(/5 of 5 attempts left/)).toBeTruthy();
    expect(screen.queryByText('Reference DAX')).toBeNull();
  });
  it('sends only the filled answers with one key, shows a chip per question and the attempts left', async () => {
    const posts = mockData();
    server.use(
      http.post(`${API}/ailab/data/challenges/${id(1)}/attempts`, async ({ request }) => {
        posts.push((await request.json()) as never);
        return HttpResponse.json({
          attempt: attempt(),
          attemptsLeft: 4,
          replayed: false,
          hints: null,
        });
      }),
    );
    const { user } = renderApp(`/ailab/data/${id(1)}`);
    const boxes = await screen.findAllByRole('textbox');
    await user.type(boxes[0] as HTMLElement, ' 12,34,567 ');
    await user.type(boxes[1] as HTMLElement, 'North');
    await user.click(screen.getByRole('button', { name: 'Submit answers' }));
    expect(await screen.findByText(/Score 67 out of 100: 4 of 6 correct/)).toBeTruthy();
    expect(posts).toHaveLength(1);
    expect(posts[0]?.answers).toEqual({ net_revenue: '12,34,567', top_region: 'North' });
    expect(posts[0]?.requestKey).toMatch(/^[a-z0-9]{24}$/);
    const chips = within(screen.getByRole('list', { name: 'Result of each question' }));
    expect(chips.getAllByText('Not correct')).toHaveLength(2);
    expect(chips.getAllByText('Correct')).toHaveLength(4);
    // each row still says which question it is about
    expect(chips.getAllByRole('listitem')[0]?.textContent).toMatch(
      /^Question 1(Correct|Not correct)$/,
    );
    expect(screen.getByText(/4 of 5 attempts left/)).toBeTruthy();
  });
  it('a double click is ONE request', async () => {
    const posts = mockData();
    server.use(
      http.post(`${API}/ailab/data/challenges/${id(1)}/attempts`, async ({ request }) => {
        posts.push((await request.json()) as never);
        await delay(150);
        return HttpResponse.json({
          attempt: attempt(),
          attemptsLeft: 4,
          replayed: false,
          hints: null,
        });
      }),
    );
    const { user } = renderApp(`/ailab/data/${id(1)}`);
    await user.type((await screen.findAllByRole('textbox'))[0] as HTMLElement, '1');
    const b = screen.getByRole('button', { name: 'Submit answers' });
    await user.dblClick(b);
    await screen.findByText(/Score 67/);
    expect(posts).toHaveLength(1);
  });
  it('a retry after a failed answer re-sends the SAME key; a new submission after success gets a new one', async () => {
    const posts = mockData();
    let n = 0;
    server.use(
      http.post(`${API}/ailab/data/challenges/${id(1)}/attempts`, async ({ request }) => {
        posts.push((await request.json()) as never);
        if (++n === 1) return HttpResponse.json(errorBody('internal_error', 'x'), { status: 500 });
        return HttpResponse.json({
          attempt: attempt(),
          attemptsLeft: 4,
          replayed: false,
          hints: null,
        });
      }),
    );
    const { user } = renderApp(`/ailab/data/${id(1)}`);
    await user.type((await screen.findAllByRole('textbox'))[0] as HTMLElement, '1');
    await user.click(screen.getByRole('button', { name: 'Submit answers' }));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Submit answers' }));
    await screen.findByText(/Score 67/);
    await user.click(screen.getByRole('button', { name: 'Submit answers' }));
    await waitFor(() => expect(posts).toHaveLength(3));
    expect(posts[0]?.requestKey).toBe(posts[1]?.requestKey);
    expect(posts[2]?.requestKey).not.toBe(posts[1]?.requestKey);
  });
  it('needs an answer to submit, and says so in words when the attempts are used up', async () => {
    mockData({ challenge: detail({ attemptsLeft: 0 }) });
    const { user } = renderApp(`/ailab/data/${id(1)}`);
    await user.type((await screen.findAllByRole('textbox'))[0] as HTMLElement, '1');
    expect(screen.getByRole('button', { name: 'Submit answers' })).toBeDisabled();
    expect(screen.getByText('No attempts left')).toBeTruthy();
  });
  it('explains a refused attempt in plain words', async () => {
    mockData();
    server.use(
      http.post(`${API}/ailab/data/challenges/${id(1)}/attempts`, () =>
        HttpResponse.json(errorBody('attempts_exhausted', 'internal'), { status: 409 }),
      ),
    );
    const { user } = renderApp(`/ailab/data/${id(1)}`);
    await user.type((await screen.findAllByRole('textbox'))[0] as HTMLElement, '1');
    await user.click(screen.getByRole('button', { name: 'Submit answers' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/used all your attempts/);
  });
  it('shows the reference DAX only when the API sent it (a perfect attempt)', async () => {
    mockData({
      challenge: detail({
        bestScore: 100,
        hints: [{ questionId: 'net_revenue', text: 'Net Revenue = SUMX(Orders, 1)' }],
      }),
    });
    renderApp(`/ailab/data/${id(1)}`);
    expect(await screen.findByText('Reference DAX')).toBeTruthy();
    expect(screen.getByText(/Net Revenue = SUMX/)).toBeTruthy();
  });
  it('has My attempts and Leaderboard tabs', async () => {
    mockData();
    const { user } = renderApp(`/ailab/data/${id(1)}`);
    await user.click(await screen.findByRole('tab', { name: 'My attempts' }));
    expect(await screen.findByText(/Attempt 1: score 67/)).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Leaderboard' }));
    expect(await screen.findByRole('table', { name: /Leaderboard/ })).toBeTruthy();
    expect(screen.getByText('Learner 1')).toBeTruthy();
  });
});

describe('the project check', () => {
  const zip = (name = 'p.zip', size = 10) =>
    new File([new Uint8Array(size)], name, { type: 'application/zip' });
  it('refuses a file that is not a .zip and one over 5 MB, before sending anything', async () => {
    mockData();
    let sent = 0;
    server.use(
      http.post(`${API}/ailab/data/project-check`, () => {
        sent++;
        return HttpResponse.json(check());
      }),
    );
    const { user } = renderApp('/ailab/data');
    await user.click(await screen.findByRole('tab', { name: 'Project check' }));
    const input = await screen.findByLabelText('Project .zip file');
    await user.upload(input, new File(['x'], 'p.pbix'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Choose a .zip file/);
    await user.upload(input, zip('big.zip', PROJECT_MAX_BYTES + 1));
    expect(await screen.findByRole('alert')).toHaveTextContent(/larger than 5 MB/);
    expect(sent).toBe(0);
  });
  it('uploads, shows the score, the failed criterion with how to fix it, and the history', async () => {
    mockData();
    let type: string | null = null;
    server.use(
      http.post(`${API}/ailab/data/project-check`, ({ request }) => {
        type = request.headers.get('content-type');
        return HttpResponse.json(check());
      }),
    );
    const { user } = renderApp('/ailab/data');
    await user.click(await screen.findByRole('tab', { name: 'Project check' }));
    expect(screen.getByText(/Zip the WHOLE project folder/)).toBeTruthy();
    await user.upload(await screen.findByLabelText('Project .zip file'), zip());
    expect(await screen.findAllByText('Score 85 out of 100')).toHaveLength(2); // the result and the history row
    expect(type).toMatch(/^multipart\/form-data/);
    expect(screen.getByText(/How to fix: Add a Slicer visual/)).toBeTruthy();
    expect(screen.getByText('Not yet: 0 of 5 points')).toBeTruthy();
    expect(screen.getByText('Passed: 10 points')).toBeTruthy();
  });
  it('an unreadable project shows the reason and NO score', async () => {
    mockData();
    server.use(
      http.post(`${API}/ailab/data/project-check`, () =>
        HttpResponse.json(
          check({
            score: null,
            format: 'unreadable',
            report: {
              readable: false,
              reason: 'The file is not a ZIP archive.',
              summary: null,
              measures: [],
              criteria: [],
            },
          }),
        ),
      ),
    );
    const { user } = renderApp('/ailab/data');
    await user.click(await screen.findByRole('tab', { name: 'Project check' }));
    await user.upload(await screen.findByLabelText('Project .zip file'), zip());
    expect(await screen.findByText('We could not read this project')).toBeTruthy();
    expect(screen.getByText('The file is not a ZIP archive.')).toBeTruthy();
    expect(screen.queryByText(/Score \d+ out of 100/)).toBeNull();
  });
  it('says the rate limit in words', async () => {
    mockData();
    server.use(
      http.post(`${API}/ailab/data/project-check`, () =>
        HttpResponse.json(errorBody('rate_limited', 'x'), { status: 429 }),
      ),
    );
    const { user } = renderApp('/ailab/data');
    await user.click(await screen.findByRole('tab', { name: 'Project check' }));
    await user.upload(await screen.findByLabelText('Project .zip file'), zip());
    expect(await screen.findByRole('alert')).toHaveTextContent(/5 projects a minute/);
  });
});

describe('the staff page', () => {
  const managed = (over: Partial<DataManagedChallenge> = {}): DataManagedChallenge => ({
    id: id(1),
    key: 'retail-sales',
    title: 'Retail Sales Analysis',
    brief: 'Brief.',
    status: 'draft',
    attemptsCap: 5,
    definitionVersion: 1,
    attempts: 0,
    updatedAt: AT,
    ...over,
  });
  it('is not for learners', async () => {
    mockData();
    renderApp('/ailab/manage/data');
    expect(await screen.findByText('This page is for administrators')).toBeTruthy();
  });
  it('publishes, and looks up one learner with the audit warning', async () => {
    mockSignedIn(staff);
    let patched: unknown = null;
    server.use(
      http.get(`${API}/ailab/status`, () => HttpResponse.json(status({ canManage: true }))),
      http.get(`${API}/ailab/manage/data/challenges`, () =>
        HttpResponse.json({ items: [managed()], available: [] }),
      ),
      http.patch(`${API}/ailab/manage/data/challenges/${id(1)}`, async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json(managed({ status: 'published' }));
      }),
      http.get(`${API}/members`, () =>
        HttpResponse.json({
          items: [
            {
              id: id(9),
              userId: id(8),
              email: 'asha@example.test',
              displayName: 'Asha',
              role: 'member',
              status: 'active',
              createdAt: AT,
            },
          ],
          nextCursor: null,
        }),
      ),
      http.get(`${API}/ailab/manage/data/challenges/${id(1)}/members/${id(9)}/answer-key`, () =>
        HttpResponse.json({
          member: { membershipId: id(9), name: 'Asha' },
          definitionVersion: 1,
          seedVersion: 1,
          questions: [{ id: 'net_revenue', text: 'Net revenue?', expected: '123.45' }],
          latestAttempt: { answers: { net_revenue: '1' }, score: 0, createdAt: AT },
        }),
      ),
    );
    const { user } = renderApp('/ailab/manage/data');
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(patched).toEqual({ status: 'published' }));
    expect(await screen.findByText(/written to the audit log with your name/)).toBeTruthy();
    await user.type(screen.getByLabelText('Find a learner by name or e-mail'), 'as');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.click(await screen.findByRole('button', { name: 'Show expected answers' }));
    expect(await screen.findByText('123.45')).toBeTruthy();
  });
  it('sets up an available challenge as a draft', async () => {
    mockSignedIn(staff);
    let key: unknown = null;
    server.use(
      http.get(`${API}/ailab/status`, () => HttpResponse.json(status({ canManage: true }))),
      http.get(`${API}/ailab/manage/data/challenges`, () =>
        HttpResponse.json({
          items: [],
          available: [{ key: 'retail-sales', title: 'Retail Sales Analysis' }],
        }),
      ),
      http.post(`${API}/ailab/manage/data/challenges`, async ({ request }) => {
        key = await request.json();
        return HttpResponse.json(managed(), { status: 201 });
      }),
    );
    const { user } = renderApp('/ailab/manage/data');
    await user.click(await screen.findByRole('button', { name: 'Set up as a draft' }));
    await waitFor(() => expect(key).toEqual({ key: 'retail-sales' }));
  });
});
