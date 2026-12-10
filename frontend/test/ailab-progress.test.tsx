import type { AilabStatus, Progress, Summary } from '@lms/backend/contracts';
import { PROGRESS_RULES } from '@lms/backend/contracts';
import { screen, within } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render';
import { API, adminMe, memberMe, mockSignedIn, server } from './server';

// AI Skills Lab part 4b: the progress cards on the home page and the staff summary. A learner sees a LAB level in words; the staff page has no name
// and shows only a head count below the minimum.

const learner = { ...memberMe, permissions: [...memberMe.permissions, 'ailab.use'] };
const staff = { ...adminMe, permissions: [...adminMe.permissions, 'ailab.use', 'ailab.manage'] };
const status: AilabStatus = {
  enabled: true,
  canManage: true,
  dailyCallsPerMember: 60,
  callsUsedToday: 0,
  aiAvailable: true,
};
const dom = (
  domain: Progress['domains'][number]['domain'],
  over: Partial<Progress['domains'][number]> = {},
): Progress['domains'][number] => ({
  domain,
  published: 3,
  attempted: 0,
  atLeast60: 0,
  atLeast80: 0,
  level: 'not_started',
  score: 0,
  challenges: [],
  needsRules: false,
  nextStep: `Open ${domain} and make your first attempt.`,
  ...over,
});
const progress = (): Progress => ({
  practitionerScore: 60,
  provenScore: 80,
  domains: [
    dom('llm', {
      published: 1,
      attempted: 1,
      level: 'proven',
      score: 90,
      atLeast60: 1,
      atLeast80: 1,
      nextStep: 'Every challenge is at 80 or more. Well done.',
    }),
    dom('genai', {
      attempted: 1,
      level: 'aware',
      score: 20,
      nextStep: 'Reach 60 or more in 2 more challenges to become a Practitioner.',
    }),
    dom('data'),
    dom('security', { needsRules: true, nextStep: 'Accept the rules to start.' }),
  ],
});
const summary = (): Summary => ({
  asOf: '2027-03-01T09:00:00.000Z',
  scope: 'college',
  members: 40,
  minMembers: PROGRESS_RULES.summaryMinMembers,
  domains: [
    {
      domain: 'llm',
      published: 1,
      attempted: 30,
      suppressed: false,
      practitioner: 20,
      proven: 8,
      averageBest: 71,
      histogram: [0, 0, 1, 2, 3, 4, 5, 6, 5, 4],
    },
    {
      domain: 'genai',
      published: 6,
      attempted: 3,
      suppressed: true,
      practitioner: null,
      proven: null,
      averageBest: null,
      histogram: null,
    },
    {
      domain: 'data',
      published: 1,
      attempted: 0,
      suppressed: true,
      practitioner: null,
      proven: null,
      averageBest: null,
      histogram: null,
    },
    {
      domain: 'security',
      published: 0,
      attempted: 0,
      suppressed: true,
      practitioner: null,
      proven: null,
      averageBest: null,
      histogram: null,
    },
  ],
});

describe('the progress cards on the home page', () => {
  it('shows a ring, the lab level in words and the next step for each domain', async () => {
    mockSignedIn(learner);
    server.use(
      http.get(`${API}/ailab/status`, () => HttpResponse.json({ ...status, canManage: false })),
      http.get(`${API}/ailab/progress`, () => HttpResponse.json(progress())),
    );
    renderApp('/ailab');
    expect(await screen.findByText('Lab level: Proven')).toBeTruthy();
    expect(screen.getByText('Lab level: Aware')).toBeTruthy();
    expect(screen.getAllByText(/Lab level: Not started/)).toHaveLength(2);
    expect(screen.getByText('Accept the rules to start.')).toBeTruthy();
    expect(screen.getByRole('img', { name: /LLM Lab: score 90 out of 100/ })).toBeTruthy();
    expect(screen.getByText(/to become a Practitioner/)).toBeTruthy();
    // a LAB level, never a certificate
    expect(within(screen.getByRole('main')).queryByText(/certif/i)).toBeNull();
  });
  it('still shows the four domains when the progress cannot be read', async () => {
    mockSignedIn(learner);
    server.use(
      http.get(`${API}/ailab/status`, () => HttpResponse.json({ ...status, canManage: false })),
      http.get(`${API}/ailab/progress`, () =>
        HttpResponse.json({ error: { code: 'x' } }, { status: 500 }),
      ),
    );
    renderApp('/ailab');
    expect(await screen.findByRole('link', { name: /Open LLM Lab/ })).toBeTruthy();
    expect(screen.queryByText(/Lab level/)).toBeNull();
  });
});

describe('the staff summary', () => {
  it('shows counts and a table per domain and only a head count below the minimum', async () => {
    mockSignedIn(staff);
    server.use(
      http.get(`${API}/ailab/status`, () => HttpResponse.json(status)),
      http.get(`${API}/ailab/manage/summary`, () => HttpResponse.json(summary())),
    );
    renderApp('/ailab/manage/summary');
    expect(await screen.findByRole('heading', { name: 'Lab summary' })).toBeTruthy();
    expect(screen.getByText(/whole college; it cannot yet be narrowed to one batch/)).toBeTruthy();
    expect(screen.getByText('20')).toBeTruthy();
    const table = screen.getByRole('table', { name: 'LLM Lab: members by score' });
    expect(within(table).getByText('90-100')).toBeTruthy();
    expect(screen.getByText(/3 members have tried this so far/)).toBeTruthy();
    expect(screen.getAllByText(/shown once 5 or more members have tried/)).toHaveLength(2);
    expect(screen.getAllByText('Nothing is published here yet.')).toHaveLength(1);
  });
  it('is closed to a learner', async () => {
    mockSignedIn(learner);
    server.use(http.get(`${API}/ailab/status`, () => HttpResponse.json(status)));
    renderApp('/ailab/manage/summary');
    expect(await screen.findByText('This page is for administrators')).toBeTruthy();
  });
  it('has a readable empty state when nobody has tried', async () => {
    mockSignedIn(staff);
    const s = summary();
    s.domains = s.domains.map((d) => ({ ...d, attempted: 0, suppressed: true, histogram: null }));
    server.use(
      http.get(`${API}/ailab/status`, () => HttpResponse.json(status)),
      http.get(`${API}/ailab/manage/summary`, () => HttpResponse.json(s)),
    );
    renderApp('/ailab/manage/summary');
    expect(await screen.findByText(/Nobody has tried a challenge yet/)).toBeTruthy();
  });
});
