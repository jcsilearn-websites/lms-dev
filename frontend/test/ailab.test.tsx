import type {
  AilabStatus,
  AskResult,
  Corpus,
  EvaluateResult,
  Leaderboard,
  Progress,
  SampleResult,
} from '@lms/backend/contracts';
import { screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { ailabMessage } from '../src/features/ailab/words';
import { ApiError } from '../src/shared/api/client';
import { renderApp } from './render';
import { API, errorBody, memberMe, mockSignedIn, server } from './server';

// AI Skills Lab, part 1: the plain-words messages, the home page, the RAG Lab (evaluate, ask with citations, budget used) and the
// permission-denied staff page. Learners never see hidden test questions: the screen only shows what the API sent.

const learner = { ...memberMe, permissions: [...memberMe.permissions, 'ailab.use'] };
const id = (n: number) => `00000000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const AT = '2027-03-01T09:00:00.000Z';

const status = (over: Partial<AilabStatus> = {}): AilabStatus => ({
  enabled: true,
  canManage: false,
  dailyCallsPerMember: 60,
  callsUsedToday: 3,
  aiAvailable: true,
  ...over,
});
const corpus: Corpus = {
  id: id(10),
  title: 'College Handbook',
  description: '',
  status: 'active',
  documentCount: 15,
  goldCount: 12,
  visibleGoldCount: 4,
  updatedAt: AT,
};
const evaluation: EvaluateResult = {
  hits: 7,
  total: 12,
  chunkCount: 40,
  questions: [
    {
      index: 0,
      hit: true,
      visible: true,
      question: 'When does the library shut?',
      expectedSnippet: 'closes at 1:00',
      chunkPreviews: [{ rank: 1, preview: 'On Saturdays it closes at 1:00 in the afternoon.' }],
    },
    {
      index: 1,
      hit: false,
      visible: false,
      question: null,
      expectedSnippet: null,
      chunkPreviews: null,
    },
  ],
};
const board: Leaderboard = {
  total: 1,
  items: [{ rank: 1, name: 'Learner 1', hits: 7, of: 12, topK: 3, chunkSize: 600, me: true }],
  mine: { rank: 1, hits: 7, of: 12 },
};

const progressBody = (): Progress => ({
  practitionerScore: 60,
  provenScore: 80,
  domains: (['llm', 'genai', 'data', 'security'] as const).map((domain) => ({
    domain,
    published: 0,
    attempted: 0,
    atLeast60: 0,
    atLeast80: 0,
    level: 'not_started' as const,
    score: null,
    challenges: [],
    needsRules: false,
    nextStep: 'Nothing is published here yet.',
  })),
});

function mockLab(s: AilabStatus = status()) {
  mockSignedIn(learner);
  server.use(
    http.get(`${API}/ailab/status`, () => HttpResponse.json(s)),
    http.get(`${API}/ailab/progress`, () => HttpResponse.json(progressBody())),
    http.get(`${API}/ailab/rag/corpora`, () => HttpResponse.json({ items: [corpus] })),
    http.get(`${API}/ailab/rag/corpora/${corpus.id}/leaderboard`, () => HttpResponse.json(board)),
  );
}

describe('plain-words messages', () => {
  it('never shows a raw error', () => {
    const e = (code: string, status: number) => new ApiError(status, code, 'internal text xyz');
    expect(ailabMessage(e('ailab_budget_exceeded', 429))).toMatch(/used today's AI calls/);
    expect(ailabMessage(e('ailab_llm_unavailable', 503))).toMatch(/not available right now/);
    expect(ailabMessage(e('ailab_llm_unavailable', 503))).not.toMatch(/xyz/);
    expect(ailabMessage(e('ailab_disabled', 403))).toMatch(/not switched on/);
  });
});

describe('AI Skills Lab home', () => {
  it('shows four domains, the LLM Lab, the Prompt Arena, Power BI and the Security Lab are open', async () => {
    mockLab();
    renderApp('/ailab');
    expect(await screen.findByRole('heading', { name: 'AI Skills Lab' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'LLM Lab' })).toBeTruthy();
    expect(screen.queryAllByText('Coming soon')).toHaveLength(0);
    expect(
      screen.getByRole('link', { name: /Open Cyber Security & Ethical Hacking/ }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open Power BI & Data Analytics/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open Prompt Arena/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open LLM Lab/ })).toBeTruthy();
  });

  it('says it is switched off and offers no link', async () => {
    mockLab(status({ enabled: false }));
    renderApp('/ailab');
    expect(await screen.findByText(/not switched on for your college/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Open LLM Lab/ })).toBeNull();
  });

  it('shows an error state with a retry when the status cannot load', async () => {
    mockSignedIn(learner);
    server.use(
      http.get(`${API}/ailab/status`, () =>
        HttpResponse.json(errorBody('internal_error', 'x'), { status: 500 }),
      ),
    );
    renderApp('/ailab');
    expect(await screen.findByRole('button', { name: /retry|try again/i })).toBeTruthy();
  });
});

describe('RAG Lab', () => {
  it('evaluates: ring, visible questions with previews, hidden ones as hit or miss only', async () => {
    mockLab();
    server.use(
      http.post(`${API}/ailab/rag/corpora/${corpus.id}/evaluate`, () =>
        HttpResponse.json(evaluation),
      ),
    );
    const { user } = renderApp('/ailab/llm');
    await user.click(await screen.findByRole('button', { name: 'Evaluate' }));
    expect(await screen.findByRole('img', { name: '7 of 12 questions answered' })).toBeTruthy();
    expect(screen.getByText('When does the library shut?')).toBeTruthy();
    expect(screen.getByText('Hidden question 2')).toBeTruthy();
    expect(screen.getByText('Missed')).toBeTruthy();
  });

  it('asks a question: the answer is text and a citation chip opens its chunk', async () => {
    mockLab();
    const out: AskResult = {
      answer: '<b>Saturday</b> 1pm [1]',
      cached: false,
      chunks: [{ n: 1, documentTitle: 'Library hours', text: 'It closes at 1:00.', score: 3 }],
      citations: [1],
      inputTokens: 10,
      outputTokens: 5,
    };
    server.use(
      http.post(`${API}/ailab/rag/corpora/${corpus.id}/ask`, () => HttpResponse.json(out)),
    );
    const { user } = renderApp('/ailab/llm');
    await user.type(await screen.findByLabelText(/Ask the documents a question/), 'When?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('<b>Saturday</b> 1pm [1]')).toBeTruthy(); // as text, not markup
    await user.click(screen.getByRole('button', { name: '[1]' }));
    expect(await screen.findByText('Library hours')).toBeTruthy();
    expect(screen.getByText('It closes at 1:00.')).toBeTruthy();
  });

  it('tells a person the daily calls are used up, in words', async () => {
    mockLab(status({ callsUsedToday: 60 }));
    server.use(
      http.post(`${API}/ailab/rag/corpora/${corpus.id}/ask`, () =>
        HttpResponse.json(errorBody('ailab_budget_exceeded', 'raw server words'), { status: 429 }),
      ),
    );
    const { user } = renderApp('/ailab/llm');
    await user.type(await screen.findByLabelText(/Ask the documents a question/), 'When?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/used today's AI calls/);
    expect(alert.textContent).not.toMatch(/raw server words/);
  });

  it('shows the leaderboard with the learner marked', async () => {
    mockLab();
    renderApp('/ailab/llm');
    expect(await screen.findByText('Learner 1 (you)')).toBeTruthy();
  });
});

describe('Sampling Lab', () => {
  it('shows each run with its tokens', async () => {
    mockLab();
    const out: SampleResult = {
      runs: [
        { text: 'Bean There', inputTokens: 8, outputTokens: 3 },
        { text: 'Mug Shot', inputTokens: 8, outputTokens: 3 },
      ],
      callsUsed: 2,
    };
    server.use(http.post(`${API}/ailab/llm/sample`, () => HttpResponse.json(out)));
    const { user } = renderApp('/ailab/llm');
    await user.click(await screen.findByRole('tab', { name: 'Sampling Lab' }));
    await user.click(await screen.findByRole('button', { name: 'Run' }));
    expect(await screen.findByText('Bean There')).toBeTruthy();
    expect(screen.getByText('Mug Shot')).toBeTruthy();
    expect(screen.getAllByText(/8 tokens in, 3 tokens out/)).toHaveLength(2);
    // fewer runs than asked: said plainly
    expect(screen.getByText(/ran out after 2/)).toBeTruthy();
  });
});

describe('staff page', () => {
  it('a learner is told they have no permission, and no staff request is made', async () => {
    mockLab();
    let asked = false;
    server.use(
      http.get(`${API}/ailab/settings`, () => {
        asked = true;
        return HttpResponse.json({});
      }),
    );
    renderApp('/ailab/manage');
    await waitFor(() =>
      expect(screen.getByText(/do not have permission to manage AI Skills Lab/)).toBeTruthy(),
    );
    expect(asked).toBe(false);
  });
});
