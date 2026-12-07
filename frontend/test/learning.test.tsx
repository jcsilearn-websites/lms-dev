import type {
  BoardPage,
  MyProgramDetail,
  MyRewards,
  MySkills,
  Recommendations,
} from '@lms/backend/contracts';
import { screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { exactPercent, lockWords } from '../src/features/learning/words';
import { renderApp } from './render';
import { API, errorBody, memberMe, mockSignedIn, server } from './server';

// The learner's training screens: what holds an item closed is said in words, scores are rounded from the exact value, others on a
// leaderboard stay anonymous until they choose otherwise, and the public certificate check gives no hint about unknown numbers.

const id = (n: number) => `00000000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const AT = '2027-03-01T09:00:00.000Z';

describe('words and sums', () => {
  it('says each lock rule in plain words', () => {
    const lock = { refTitle: null, minPercent: null, at: null };
    expect(lockWords({ ...lock, kind: 'after_complete', refTitle: 'Intro' })).toBe(
      'Finish "Intro" first',
    );
    expect(lockWords({ ...lock, kind: 'min_score', refTitle: 'Quiz 1', minPercent: 70 })).toBe(
      'Score 70% in "Quiz 1" first',
    );
    expect(lockWords({ ...lock, kind: 'date', at: AT })).toMatch(/^Opens .*2027/);
  });
  it('rounds a score once, from the exact fraction', () => {
    expect(exactPercent('2', '3')).toBe(67);
    expect(exactPercent('1', '8')).toBe(13); // 12.5 rounds up
    expect(exactPercent('0', '0')).toBeNull();
  });
});

const detail: MyProgramDetail = {
  programId: id(1),
  code: 'IRC',
  title: 'Employability',
  description: 'Twelve weeks',
  durationWeeks: 12,
  batchName: 'Batch 1',
  startDate: '2027-01-10',
  done: 1,
  total: 2,
  placement: { offeringId: id(2), itemId: id(3), title: 'Where you stand', taken: false },
  stages: [
    {
      stageId: id(4),
      title: 'Quarter 1',
      courses: [
        {
          offeringId: id(2),
          title: 'Communication',
          items: [
            {
              itemId: id(5),
              title: 'Intro',
              kind: 'text',
              required: true,
              status: 'completed',
              lock: null,
            },
            {
              itemId: id(6),
              title: 'Advanced',
              kind: 'text',
              required: true,
              status: 'not_started',
              lock: { kind: 'after_complete', refTitle: 'Intro', minPercent: null, at: null },
            },
          ],
        },
      ],
    },
  ],
};
const skill = (n: number, name: string, num: string, den: string) => ({
  skillId: id(n),
  key: name.toLowerCase(),
  name,
  num,
  den,
  evidence: 1,
  percent: null,
  level: null,
  minPercent: null,
  belowMinimum: false,
});
const skills: MySkills = {
  programId: id(1),
  asOf: AT,
  skills: [skill(7, 'Communication', '2', '3'), skill(8, 'Reasoning', '1', '4')],
};
const recommendations: Recommendations = {
  programId: id(1),
  asOf: AT,
  gaps: [
    { skillId: id(8), name: 'Reasoning', percent: 25, target: 60, source: 'work', weak: true },
  ],
  items: [
    {
      itemId: id(9),
      offeringId: id(2),
      title: 'Logic drills',
      kind: 'text',
      skillId: id(8),
      locked: false,
      reason: 'Weak in Reasoning, this trains Reasoning',
    },
  ],
  programs: [],
};

describe('a program', () => {
  it('shows progress, the locked rule, skills with the strongest and weakest, and why something is suggested', async () => {
    mockSignedIn(memberMe);
    server.use(
      http.get(`${API}/me/programs/${id(1)}`, () => HttpResponse.json(detail)),
      http.get(`${API}/me/programs/${id(1)}/skills`, () => HttpResponse.json(skills)),
      http.get(`${API}/me/programs/${id(1)}/recommendations`, () =>
        HttpResponse.json(recommendations),
      ),
    );
    renderApp(`/learn/programs/${id(1)}`);
    expect(await screen.findByText('Locked: Finish "Intro" first')).toBeInTheDocument();
    // a locked item is not a link
    expect(screen.queryByRole('link', { name: 'Advanced' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Intro' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start the placement test' })).toBeInTheDocument();
    expect(await screen.findByText('67%')).toBeInTheDocument();
    expect(screen.getByText('25%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Reasoning score' })).toHaveAttribute(
      'aria-valuenow',
      '25',
    );
    expect(await screen.findByText('Weak in Reasoning, this trains Reasoning')).toBeInTheDocument();
  });

  it('of someone else is an error with a way home, not a blank page', async () => {
    mockSignedIn(memberMe);
    server.use(
      http.get(`${API}/me/programs/${id(1)}`, () =>
        HttpResponse.json(errorBody('program_not_found', 'Program not found'), { status: 404 }),
      ),
    );
    renderApp(`/learn/programs/${id(1)}`);
    expect(await screen.findByText('Program not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the home page' })).toBeInTheDocument();
  });

  it('says so when there is none', async () => {
    mockSignedIn(memberMe);
    server.use(http.get(`${API}/me/programs`, () => HttpResponse.json({ items: [] })));
    renderApp('/learn');
    expect(await screen.findByText('You are not in a program yet')).toBeInTheDocument();
  });
});

describe('achievements', () => {
  it('shows XP, the streak by the college day, the forgiven day and the badges', async () => {
    mockSignedIn(memberMe);
    const rewards: MyRewards = {
      totalXp: 120,
      itemsCompleted: 3,
      assessmentsPassed: 1,
      milestones: 0,
      certificates: 0,
      currentStreak: 4,
      longestStreak: 6,
      lastActiveDay: '2027-03-13',
      today: '2027-03-14',
      forgivenDays: ['2027-03-11'],
      badges: [
        { id: id(1), key: 'first', name: 'First step', description: 'One item', awardedAt: AT },
      ],
      asOf: AT,
    };
    server.use(http.get(`${API}/me/rewards`, () => HttpResponse.json(rewards)));
    renderApp('/learn/achievements');
    expect(await screen.findByText('120')).toBeInTheDocument();
    expect(screen.getByText(/Finish an item today, 14 Mar 2027/)).toBeInTheDocument();
    expect(screen.getByText(/Forgiven by the grace rule.*11 Mar 2027/)).toBeInTheDocument();
    expect(screen.getByText('First step')).toBeInTheDocument();
    expect(screen.getByText(/1 quiz passed/)).toBeInTheDocument();
  });
});

describe('leaderboards', () => {
  it('keeps others anonymous, shows my rank, loads more by rank and saves the name choice', async () => {
    mockSignedIn(memberMe);
    const page = (after: number | null): BoardPage => ({
      kind: 'batch',
      boardId: id(1),
      period: 'week',
      asOf: AT,
      items: after
        ? [{ rank: 3, xp: 5, displayName: 'Open Person', isMe: false }]
        : [
            { rank: 1, xp: 30, displayName: null, isMe: false },
            // the API always names you to yourself
            { rank: 2, xp: 20, displayName: 'My Name', isMe: true },
          ],
      nextCursor: after ? null : 2,
      me: { rank: 2, xp: 20 },
    });
    let saved: unknown = null;
    server.use(
      http.get(`${API}/me/leaderboards`, () =>
        HttpResponse.json({
          boards: [
            { kind: 'batch', boardId: id(1), title: 'Batch 1', week: null, all: null, asOf: AT },
          ],
        }),
      ),
      http.get(`${API}/me/leaderboard-preference`, () => HttpResponse.json({ showName: false })),
      http.put(`${API}/me/leaderboard-preference`, async ({ request }) => {
        saved = await request.json();
        return HttpResponse.json({ showName: true });
      }),
      http.get(`${API}/leaderboards/batch/${id(1)}`, ({ request }) =>
        HttpResponse.json(page(Number(new URL(request.url).searchParams.get('after')) || null)),
      ),
    );
    const { user } = renderApp('/learn/leaderboards');
    expect(await screen.findByText(/Your rank: 2, with 20 XP/)).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Anonymous learner' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'My Name (you)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('cell', { name: 'Open Person' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    const toggle = screen.getByRole('checkbox', { name: 'Show my name on leaderboards' });
    expect(toggle).toHaveAccessibleDescription(/other learners in your batch and program see/);
    await user.click(toggle);
    await waitFor(() => expect(saved).toEqual({ showName: true }));
    await waitFor(() => expect(toggle).toBeChecked());
  });
});

describe('certificates', () => {
  it('offers the download and the link to copy', async () => {
    mockSignedIn(memberMe);
    server.use(
      http.get(`${API}/me/certificates`, () =>
        HttpResponse.json({
          items: [
            {
              id: id(1),
              programId: id(2),
              programTitle: 'Employability',
              batchId: id(3),
              membershipId: id(4),
              holderName: 'Asha',
              level: 'Advanced',
              code: 'AAAA-BBBB-CCCC-DDDD-E',
              status: 'issued',
              issuedAt: AT,
              platformApprovedAt: null,
              revokedAt: null,
              revokeReason: null,
              pdfState: 'ready',
              verifyUrl: 'https://learn.example/verify/AAAABBBBCCCCDDDDE',
            },
          ],
          nextCursor: null,
        }),
      ),
    );
    const { user } = renderApp('/learn/certificates');
    await user.click(
      await screen.findByRole('button', {
        name: 'Copy verification link for Employability',
      }),
    );
    expect(await navigator.clipboard.readText()).toBe(
      'https://learn.example/verify/AAAABBBBCCCCDDDDE',
    );
    expect(
      screen.getByRole('button', { name: 'Download PDF for Employability' }),
    ).toBeInTheDocument();
  });

  it('checks a certificate without signing in and shows only what the API returns', async () => {
    server.use(
      http.get(`${API}/certificates/verify/GOOD`, () =>
        HttpResponse.json({ status: 'valid', holder: 'Asha', program: 'Employability' }),
      ),
    );
    renderApp('/verify/GOOD');
    expect(await screen.findByText('This certificate is valid')).toBeInTheDocument();
    expect(screen.getByText('Asha')).toBeInTheDocument();
    expect(screen.queryByText('College')).not.toBeInTheDocument();
  });

  it.each(['not_found', 'invalid'] as const)(
    'answers a %s number with the same words',
    async (status) => {
      server.use(http.get(`${API}/certificates/verify/NOPE`, () => HttpResponse.json({ status })));
      renderApp('/verify/NOPE');
      expect(await screen.findByText('No certificate was found')).toBeInTheDocument();
      expect(screen.getByText(/Check the number and try again/)).toBeInTheDocument();
    },
  );
});
