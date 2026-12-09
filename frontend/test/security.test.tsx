import type { AilabStatus, SecurityChallengeDetail, SecurityRules } from '@lms/backend/contracts';
import { SECURITY_LIMITS } from '@lms/backend/contracts';
import { screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { FLAG_LOCK_MINUTES, FLAG_WRONG_LIMIT } from '../src/features/ailab/security.api';
import { securityMessage } from '../src/features/ailab/words';
import { ApiError } from '../src/shared/api/client';
import { renderApp } from './render';
import { API, memberMe, mockSignedIn, server } from './server';

// AI Skills Lab part 4: the rules gate, the code review and the flag puzzles. A learner sees only what the API sent.

const learner = { ...memberMe, permissions: [...memberMe.permissions, 'ailab.use'] };
const id = (n: number) => `00000000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const status: AilabStatus = {
  enabled: true,
  canManage: false,
  dailyCallsPerMember: 60,
  callsUsedToday: 0,
  aiAvailable: true,
};
const rules = (accepted: boolean): SecurityRules => ({
  version: 1,
  title: 'Rules of engagement',
  points: ['Only the files in this lab are in scope.', 'Never test a real system.'],
  accepted,
  acceptedAt: accepted ? '2027-03-01T09:00:00.000Z' : null,
});
const base: SecurityChallengeDetail = {
  id: id(1),
  key: 'offline-ctf',
  kind: 'flags',
  title: 'Offline CTF',
  brief: 'Solve the puzzles.',
  attemptsCap: 1,
  attemptsLeft: 1,
  bestScore: null,
  files: [],
  questions: [],
  classes: [],
  snippets: [],
  puzzles: [],
};
const flags: SecurityChallengeDetail = {
  ...base,
  puzzles: [
    {
      id: 'shift',
      title: 'Shifted letters',
      description: 'A message was shifted.',
      files: ['shift.txt'],
      solved: false,
      lockedUntil: null,
      guessesLeft: 10,
    },
    {
      id: 'xor',
      title: 'One-byte key',
      description: 'XOR.',
      files: ['xor.bin'],
      solved: false,
      lockedUntil: new Date(Date.now() + 600_000).toISOString(),
      guessesLeft: 0,
    },
  ],
};
const review: SecurityChallengeDetail = {
  ...base,
  key: 'secure-code-review',
  kind: 'code_review',
  title: 'Secure code review',
  attemptsCap: 3,
  attemptsLeft: 3,
  classes: [{ id: 'sqli', label: 'SQL injection' }],
  snippets: [
    {
      id: 's1',
      language: 'python',
      title: 'Login query',
      code: [
        'def find(name):',
        '    q = "SELECT * FROM u WHERE n=\'" + name + "\'"',
        '    return db(q)',
      ],
      options: [
        { id: 'a', text: 'Use a parameterised query' },
        { id: 'b', text: 'Strip quotes' },
      ],
      explanation: null,
    },
  ],
};

function mock(c: SecurityChallengeDetail, accepted = true) {
  mockSignedIn(learner);
  const posts: unknown[] = [];
  server.use(
    http.get(`${API}/ailab/status`, () => HttpResponse.json(status)),
    http.get(`${API}/ailab/security/rules`, () => HttpResponse.json(rules(accepted))),
    http.get(`${API}/ailab/security/challenges/${c.id}`, () => HttpResponse.json(c)),
    http.get(`${API}/ailab/security/challenges/${c.id}/leaderboard`, () =>
      HttpResponse.json({ total: 0, items: [], mine: null }),
    ),
  );
  return posts;
}

describe('the numbers and words', () => {
  it('states the same flag limits as the server', () => {
    expect(FLAG_WRONG_LIMIT).toBe(SECURITY_LIMITS.flagWrongLimit);
    expect(FLAG_LOCK_MINUTES).toBe(SECURITY_LIMITS.flagLockMinutes);
  });
  it('never shows a raw error', () => {
    const e = (code: string, st: number) => new ApiError(st, code, 'internal text xyz');
    expect(securityMessage(e('security_rules_required', 403))).toMatch(/rules of engagement/);
    expect(securityMessage(e('attempts_exhausted', 409))).toMatch(/used all your attempts/);
    expect(securityMessage(e('whatever', 500))).not.toMatch(/xyz/);
  });
});

describe('the rules gate', () => {
  it('keeps the challenge closed until the box is ticked and the rules are accepted', async () => {
    mock(flags, false);
    let sent: unknown = null;
    server.use(
      http.post(`${API}/ailab/security/rules`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(rules(true));
      }),
    );
    const { user } = renderApp(`/ailab/security/${id(1)}`);
    expect(await screen.findByText(/Never test a real system/)).toBeTruthy();
    expect(screen.queryByText('Shifted letters')).toBeNull();
    const accept = screen.getByRole('button', { name: /Accept and continue/ });
    expect((accept as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByLabelText(/I have read these rules/));
    await user.click(accept);
    await waitFor(() => expect(sent).toEqual({ version: 1 }));
    expect(await screen.findByText('Shifted letters')).toBeTruthy();
  });
});

describe('the flag puzzles', () => {
  it('shows a locked puzzle with no way to guess, and states the lock in words', async () => {
    mock(flags);
    renderApp(`/ailab/security/${id(1)}`);
    expect(await screen.findByText('One-byte key')).toBeTruthy();
    expect(screen.getByText(/after 10 wrong guesses/)).toBeTruthy();
    const input = screen.getByLabelText(/Flag for "One-byte key"/) as HTMLInputElement;
    expect(input.disabled).toBe(true);
  });
  it('shows the server message for a wrong flag and the guesses left', async () => {
    mock(flags);
    server.use(
      http.post(`${API}/ailab/security/challenges/${id(1)}/flags/shift`, () =>
        HttpResponse.json({
          puzzleId: 'shift',
          status: 'wrong',
          guessesLeft: 9,
          lockedUntil: null,
          message: 'That is not the flag. Keep going.',
        }),
      ),
    );
    const { user } = renderApp(`/ailab/security/${id(1)}`);
    await user.type(await screen.findByLabelText(/Flag for "Shifted letters"/), 'JCS{nope}');
    await user.click(screen.getAllByRole('button', { name: /Submit flag/ })[0] as HTMLElement);
    expect(await screen.findByText('That is not the flag. Keep going.')).toBeTruthy();
    expect(screen.getByText(/9 guesses left/)).toBeTruthy();
  });
});

describe('the code review', () => {
  it('sends the ticked lines, the class and the fix with ONE key, and shows the explanation', async () => {
    mock(review);
    const bodies: { answers: Record<string, string>; requestKey: string }[] = [];
    server.use(
      http.post(`${API}/ailab/security/challenges/${id(1)}/attempts`, async ({ request }) => {
        bodies.push((await request.json()) as (typeof bodies)[number]);
        return HttpResponse.json({
          attempt: {
            id: id(60),
            correct: 3,
            total: 3,
            score: 100,
            perfect: true,
            results: [
              { id: 's1.lines', correct: true },
              { id: 's1.class', correct: true },
              { id: 's1.fix', correct: true },
            ],
            createdAt: '2027-03-01T09:00:00.000Z',
          },
          attemptsLeft: 2,
          replayed: false,
          explanations: [{ snippetId: 's1', text: 'Parameters keep data out of the SQL.' }],
        });
      }),
    );
    const { user } = renderApp(`/ailab/security/${id(1)}`);
    await user.click(await screen.findByLabelText('Line 2'));
    await user.selectOptions(screen.getByLabelText(/What kind of flaw/), 'sqli');
    await user.click(screen.getByLabelText('Use a parameterised query'));
    await user.click(screen.getByRole('button', { name: /Submit answers/ }));
    expect(await screen.findByText(/Parameters keep data out of the SQL/)).toBeTruthy();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.answers).toEqual({
      's1.lines': '2',
      's1.class': 'sqli',
      's1.fix': 'a',
    });
    expect(bodies[0]?.requestKey).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(screen.getByText(/2 of 3 attempts left/)).toBeTruthy();
  });
});
