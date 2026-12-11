import type { CareerPath, CurriculumView } from '@lms/backend/contracts';
import { screen, within } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render';
import { API, adminMe, memberMe, mockSignedIn, server } from './server';

// The professional track screens: a learner's own path with one next step, and the staff curriculum view that hides small counts.

const learner = { ...memberMe, permissions: [...memberMe.permissions, 'ailab.use'] };
const staff = { ...adminMe, permissions: [...adminMe.permissions, 'training.manage'] };
const OFFERING = '01910000-0000-7000-8000-000000000001';
const ITEM = '01910000-0000-7000-8000-000000000002';

const step = { kind: 'lesson' as const, title: 'Tokens and cost', itemId: ITEM, done: false };
const path: CareerPath = {
  installed: true,
  title: 'AI Industry Ready',
  next: { domain: 'Large language models', level: 'Foundation', offeringId: OFFERING, step },
  domains: [
    {
      key: 'llm',
      title: 'Large language models',
      levels: [
        {
          key: 'f',
          title: 'Foundation',
          offeringId: OFFERING,
          hours: 20,
          done: 0,
          total: 3,
          examPercent: null,
          examPassed: false,
          modules: [{ title: 'Basics', steps: [step] }],
          assessment: [],
          labs: [{ label: 'LLM Lab', path: '/ailab/llm' }],
        },
      ],
    },
  ],
  capstone: null,
};

const view: CurriculumView = {
  installed: true,
  title: 'AI Industry Ready',
  minimum: 5,
  outcomesStatus: 'Draft for the Board of Studies.',
  programOutcomes: [{ id: 'PO1', title: 'Engineering knowledge' }],
  domains: [
    {
      key: 'llm',
      title: 'Large language models',
      levels: [
        {
          key: 'f',
          title: 'Foundation',
          courseCode: 'AIIRP-LLM-F',
          hours: 20,
          quizzes: 2,
          quizQuestions: 20,
          examPaper: 30,
          examBank: 36,
          outcomes: [{ id: 'CO1', bloom: 'apply', text: 'Calculate token usage', po: { PO1: 3 } }],
          modules: [
            { title: 'Basics', hours: 3, lessons: [{ title: 'Tokens', topics: ['Merging'] }] },
          ],
          learners: null,
          attempted: null,
          passPercent: null,
        },
      ],
    },
  ],
};

describe('My career path', () => {
  it('shows the next step and each level with what is done', async () => {
    mockSignedIn(learner);
    server.use(http.get(`${API}/curriculum/path`, () => HttpResponse.json(path)));
    renderApp('/ailab/path');
    const next = await screen.findByRole('region', { name: 'Next step' });
    expect(within(next).getByRole('link', { name: /Tokens and cost/ })).toHaveAttribute(
      'href',
      `/offerings/${OFFERING}/items/${ITEM}`,
    );
    expect(screen.getByText(/0 of 3 steps done/)).toBeInTheDocument();
    expect(screen.getByText(/Exit exam not taken/)).toBeInTheDocument();
  });

  it('says so when the college has no track', async () => {
    mockSignedIn(learner);
    server.use(
      http.get(`${API}/curriculum/path`, () =>
        HttpResponse.json({
          installed: false,
          title: '',
          next: null,
          domains: [],
          capstone: null,
        } satisfies CareerPath),
      ),
    );
    renderApp('/ailab/path');
    expect(await screen.findByText('No career track yet')).toBeInTheDocument();
  });
});

describe('Curriculum', () => {
  it('shows outcomes and does not give counts below the minimum', async () => {
    mockSignedIn(staff);
    server.use(http.get(`${API}/curriculum/manage`, () => HttpResponse.json(view)));
    renderApp('/training/curriculum');
    expect(await screen.findByText('Calculate token usage')).toBeInTheDocument();
    expect(screen.getByText(/Learners enrolled: fewer than 5/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeInTheDocument();
  });

  it('is not opened without the permission', async () => {
    mockSignedIn(learner);
    renderApp('/training/curriculum');
    expect(await screen.findByText('You do not have access to this page')).toBeInTheDocument();
  });
});
