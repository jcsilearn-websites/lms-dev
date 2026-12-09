import type {
  OutlineDto,
  ProgramDetail,
  UnlockOverrideDto,
  UnlockOverrideList,
  UnlockRuleList,
} from '@lms/backend/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { overrideState } from '../src/features/courses/OverridesPage';
import { renderApp } from './render';
import { API, adminMe, errorBody, memberMe, mockSignedIn, server } from './server';

// Editing a program (levels, stage order, deletion, milestone and practical items) and opening content for one learner.

const id = (n: number) => `00000000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const AT = '2027-03-01T09:00:00.000Z';
const trainingAdmin = {
  ...adminMe,
  permissions: [...adminMe.permissions, 'training.read', 'training.manage'],
};

const stage = (n: number, title: string): ProgramDetail['stages'][number] => ({
  id: id(n),
  position: n,
  title,
  milestoneItemId: null,
  offerings: [{ offeringId: id(30), courseCode: 'CS1', title: 'Course one' }],
});
const detail: ProgramDetail = {
  id: id(1),
  code: 'EMP',
  title: 'Employability',
  description: '',
  status: 'draft',
  durationWeeks: 12,
  completionRules: {},
  levelThresholds: [
    { name: 'Beginner', minPercent: 0 },
    { name: 'Ready', minPercent: 70 },
  ],
  finalItemId: null,
  requirePlatformApproval: false,
  showScoresInVerification: false,
  origin: 'tenant',
  packageCode: null,
  packageVersion: null,
  stages: [stage(2, 'Foundation'), stage(3, 'Practice')],
  skills: [],
  createdAt: AT,
  updatedAt: AT,
};
const item = (n: number, kind: 'assessment' | 'assignment' | 'text', title: string) => ({
  id: id(n),
  moduleId: id(40),
  kind,
  title,
  published: true,
  required: true,
  completion: 'manual' as const,
  hasProgress: false,
  availableFrom: null,
  locked: false,
  url: null,
  file: null,
  video: null,
  hasBody: false,
});
const outline: OutlineDto = {
  offeringId: id(30),
  canEdit: false,
  modules: [
    {
      id: id(40),
      title: 'Week 1',
      published: true,
      availableFrom: null,
      hasProgress: false,
      items: [
        item(41, 'assessment', 'Milestone quiz'),
        item(42, 'assignment', 'Lab report'),
        item(43, 'text', 'Reading'),
      ],
    },
  ],
};

function mockProgram() {
  mockSignedIn(trainingAdmin);
  server.use(
    http.get(`${API}/training-programs/${id(1)}`, () => HttpResponse.json(detail)),
    http.get(`${API}/training-programs/${id(1)}/batches`, () =>
      HttpResponse.json({ items: [], nextCursor: null }),
    ),
    http.get(`${API}/skills`, () => HttpResponse.json({ items: [], nextCursor: null })),
    http.get(`${API}/offerings/${id(30)}/outline`, () => HttpResponse.json(outline)),
  );
}

describe('editing a program', () => {
  it('moves a stage and saves levels, a milestone and practical work', async () => {
    mockProgram();
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.post(`${API}/training-programs/${id(1)}/stages/reorder`, async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(detail);
      }),
      http.patch(`${API}/training-programs/${id(1)}/stages/${id(2)}`, async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(detail);
      }),
      http.patch(`${API}/training-programs/${id(1)}`, async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(detail);
      }),
    );
    const { user } = renderApp(`/training/programs/${id(1)}`);

    await user.click(await screen.findByRole('button', { name: 'Move up: stage Practice' }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ stageIds: [id(3), id(2)] }));
    expect(screen.getByRole('button', { name: 'Move up: stage Foundation' })).toBeDisabled();

    const milestone = await screen.findByLabelText('Milestone assessment of Foundation');
    await within(milestone).findByRole('option', { name: 'Milestone quiz' }, { timeout: 4000 });
    expect(within(milestone).queryByRole('option', { name: 'Reading' })).toBeNull();
    await user.selectOptions(milestone, id(41));
    await waitFor(() => expect(sent.at(-1)).toEqual({ milestoneItemId: id(41) }));

    const second = screen.getByLabelText('Level 2 from (%)');
    await user.clear(second);
    await user.type(second, '80');
    await user.click(screen.getByRole('button', { name: 'Save levels' }));
    await waitFor(() =>
      expect(sent.at(-1)).toEqual({
        levelThresholds: [
          { name: 'Beginner', minPercent: 0 },
          { name: 'Ready', minPercent: 80 },
        ],
      }),
    );

    await user.click(screen.getByText(/Practical assignments every learner must finish/));
    await user.click(screen.getByRole('checkbox', { name: 'Lab report' }));
    await user.click(screen.getByRole('button', { name: 'Save rules' }));
    await waitFor(() =>
      expect(sent.at(-1)).toMatchObject({ completionRules: { practicalItemIds: [id(42)] } }),
    );
  });

  it('asks before deleting and shows why the server refused', async () => {
    mockProgram();
    const why = 'This program cannot be deleted while learners are enrolled (3 now).';
    server.use(
      http.delete(`${API}/training-programs/${id(1)}`, () =>
        HttpResponse.json(errorBody('program_has_learners', why), { status: 409 }),
      ),
    );
    const { user } = renderApp(`/training/programs/${id(1)}`);
    await user.click(await screen.findByRole('button', { name: 'Delete program' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete "Employability"?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete program' }));
    // the toast says it too: the page's own message is the one that stays beside the button
    const alerts = await screen.findAllByRole('alert', {}, { timeout: 3000 });
    expect(alerts.some((x) => x.tagName === 'P' && x.textContent?.includes('3 now'))).toBe(true);
  });
});

const rules: UnlockRuleList = {
  items: [
    {
      id: id(50),
      targetKind: 'item',
      targetId: id(41),
      ruleKind: 'date',
      refItemId: null,
      minPercent: null,
      unlockAt: '2099-01-01T00:00:00.000Z',
      createdAt: AT,
    },
  ],
};
const override: UnlockOverrideDto = {
  id: id(60),
  participantId: id(61),
  learnerName: 'Meena',
  reason: 'Was away',
  expiresAt: null,
  targetKind: 'item',
  targetId: id(41),
  grantedAt: AT,
  revokedAt: null,
};

describe('opening content for one learner', () => {
  it('says whether an override is in force', () => {
    const now = Date.parse(AT);
    expect(overrideState(override, now)).toBe('in force');
    expect(overrideState({ ...override, expiresAt: AT }, now)).toBe('expired');
    expect(overrideState({ ...override, revokedAt: AT }, now)).toBe('revoked');
  });

  it('grants with a reason and an end, and asks before revoking', async () => {
    mockSignedIn(memberMe);
    let body: unknown;
    let revoked = false;
    server.use(
      http.get(`${API}/offerings/${id(30)}/unlock-overrides`, () =>
        HttpResponse.json({ items: [override] } satisfies UnlockOverrideList),
      ),
      http.get(`${API}/offerings/${id(30)}/unlock-rules`, () => HttpResponse.json(rules)),
      http.get(`${API}/offerings/${id(30)}/outline`, () => HttpResponse.json(outline)),
      http.get(`${API}/offerings/${id(30)}/participants`, () =>
        HttpResponse.json({
          items: [
            {
              id: id(61),
              userId: id(62),
              displayName: 'Meena',
              email: 'meena@e.test',
              participation: 'learner',
              source: 'manual',
              sectionCode: null,
              status: 'active',
              createdAt: AT,
            },
          ],
          nextCursor: null,
        }),
      ),
      http.post(`${API}/offerings/${id(30)}/unlock-overrides`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...override, reason: 'Hospital' }, { status: 201 });
      }),
      http.delete(`${API}/offerings/${id(30)}/unlock-overrides/${id(60)}`, () => {
        revoked = true;
        return HttpResponse.json({ ...override, revokedAt: AT });
      }),
    );
    const { user } = renderApp(`/offerings/${id(30)}/overrides`);

    const learner = await screen.findByLabelText('Learner');
    await within(learner).findByRole('option', { name: /Meena/ });
    await user.selectOptions(learner, id(61));
    await user.selectOptions(screen.getByLabelText('What to open'), id(41));
    await user.type(screen.getByLabelText('Reason'), 'Hospital');
    await user.type(screen.getByLabelText('Ends (optional)'), '2099-01-02T10:30');
    await user.click(screen.getByRole('button', { name: 'Open for this learner' }));
    await waitFor(() =>
      expect(body).toEqual({
        participantId: id(61),
        targetKind: 'item',
        targetId: id(41),
        reason: 'Hospital',
        expiresAt: new Date('2099-01-02T10:30').toISOString(),
      }),
    );

    await user.click(
      screen.getByRole('button', { name: 'Revoke the override of Meena for Milestone quiz' }),
    );
    expect(revoked).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Revoke override' }));
    await waitFor(() => expect(revoked).toBe(true));
  });
});
