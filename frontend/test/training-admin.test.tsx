import type {
  BatchLearnerPage,
  BatchTrainerList,
  CohortAnalytics,
  RecordingStatus,
  TrainingBatchDto,
} from '@lms/backend/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { REMOVAL_SENTENCE } from '../src/features/training/BatchPage';
import { analyticsCsv, csvCell } from '../src/features/training/export';
import { skillKey } from '../src/features/training/SkillsPage';
import { ruleWords } from '../src/features/training/UnlockPage';
import { renderApp } from './render';
import { API, adminMe, errorBody, memberMe, mockSignedIn, server } from './server';

// The administrator's training screens: what is shown to whom, the sentence about removal, and the export that no spreadsheet
// may read as a formula.

const id = (n: number) => `00000000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const AT = '2027-03-01T09:00:00.000Z';
const trainingAdmin = {
  ...adminMe,
  permissions: [...adminMe.permissions, 'training.read', 'training.manage', 'reward.manage'],
};

describe('the CSV export', () => {
  it('puts an apostrophe before anything a spreadsheet could run', () => {
    for (const start of ['=', '+', '-', '@', '\t']) {
      expect(csvCell(`${start}SUM(A1)`)).toBe(`'${start}SUM(A1)`);
    }
    // a carriage return also needs quoting
    expect(csvCell('\rx')).toBe('"\'\rx"');
    expect(csvCell('=HYPERLINK("a","b")')).toBe('"\'=HYPERLINK(""a"",""b"")"');
    expect(csvCell('plain, with comma')).toBe('"plain, with comma"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(12.5)).toBe('12.5');
  });

  it('neutralises names that come from the college', () => {
    const data: CohortAnalytics = {
      programId: id(1),
      batchId: null,
      asOf: AT,
      learners: 9,
      suppressed: false,
      updating: false,
      summary: {
        completed: 3,
        completionRate: 33.33,
        averageDaysToComplete: null,
        certificates: 2,
        xpTotal: 100,
        xpWeek: 10,
        activeThisWeek: 4,
        onStreak: 1,
      },
      items: [{ itemId: id(2), title: '=1+1', completed: 4, completionRate: 44 }],
      skills: [
        { skillId: id(3), name: '@talk', percent: 50, belowTarget: 2, learnersWithEvidence: 9 },
      ],
    };
    const csv = analyticsCsv('+Program', data);
    expect(csv).toContain("Program,'+Program\r\n");
    expect(csv).toContain("'=1+1,4,44");
    expect(csv).toContain("'@talk,50,2,9");
    expect(csv).not.toMatch(/(^|,)[=+@]/m);
  });
});

describe('words', () => {
  it('makes a key of a skill name', () => {
    expect(skillKey('Listening carefully')).toBe('listening_carefully');
    expect(skillKey('  3D Modelling!  ')).toBe('d_modelling');
  });

  it('says an unlock rule in plain words', () => {
    const name = (x: string) => (x === id(1) ? 'Quiz 2' : 'Quiz 1');
    const base = {
      id: id(9),
      targetKind: 'item',
      targetId: id(1),
      refItemId: id(2),
      unlockAt: null,
      createdAt: AT,
    };
    expect(ruleWords({ ...base, ruleKind: 'min_score', minPercent: 70 }, name)).toBe(
      'Quiz 2 opens after a score of 70% in "Quiz 1"',
    );
    expect(ruleWords({ ...base, ruleKind: 'after_complete', minPercent: null }, name)).toBe(
      'Quiz 2 opens after "Quiz 1" is finished',
    );
  });
});

describe('who sees what', () => {
  it('tells a member that the pages are not theirs', async () => {
    mockSignedIn(memberMe);
    renderApp('/training/rewards');
    expect(await screen.findByText('You do not have access to this page')).toBeInTheDocument();
  });

  it('shows the recording counts and nothing that deletes', async () => {
    mockSignedIn(trainingAdmin);
    const status: RecordingStatus = {
      kept: 7,
      waitingForUpload: 1,
      waitingForRemoval: 0,
      removed: { erased: 2, rejected: 0, abandoned: 3 },
    };
    server.use(http.get(`${API}/recordings/status`, () => HttpResponse.json(status)));
    renderApp('/training/audio');
    expect(await screen.findByText('Held and playable')).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(within(main).queryByRole('button', { name: /delete|remove|erase/i })).toBeNull();
  });

  it('shows the error with a way to try again', async () => {
    mockSignedIn(trainingAdmin);
    server.use(
      http.get(`${API}/recordings/status`, () =>
        HttpResponse.json(errorBody('internal_error', 'Broken'), { status: 500 }),
      ),
    );
    renderApp('/training/audio');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('removing someone from a batch', () => {
  it('names the person and says what stays before anything is sent', async () => {
    mockSignedIn(trainingAdmin);
    const batch: TrainingBatchDto = {
      id: id(1),
      programId: id(2),
      name: 'Batch A',
      startDate: '2027-01-10',
      status: 'running',
      learnerCount: 1,
      trainerCount: 0,
      createdAt: AT,
    };
    const learners: BatchLearnerPage = {
      items: [
        {
          membershipId: id(3),
          name: 'Asha',
          email: 'asha@alpha.test',
          status: 'active',
          enrolledAt: AT,
        },
      ],
      nextCursor: null,
    };
    const trainers: BatchTrainerList = { items: [] };
    let removed = 0;
    server.use(
      http.get(`${API}/training-batches/${id(1)}`, () => HttpResponse.json(batch)),
      http.get(`${API}/training-batches/${id(1)}/learners`, () => HttpResponse.json(learners)),
      http.get(`${API}/training-batches/${id(1)}/trainers`, () => HttpResponse.json(trainers)),
      http.delete(`${API}/training-batches/${id(1)}/learners/${id(3)}`, () => {
        removed += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp(`/training/batches/${id(1)}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove learner Asha' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Remove Asha from Batch A?');
    expect(dialog).toHaveTextContent(REMOVAL_SENTENCE);
    expect(removed).toBe(0);
  });
});
