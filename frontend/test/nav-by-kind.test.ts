import { describe, expect, it } from 'vitest';
import { capabilitiesOf } from '../src/app/capabilities';
import { PLATFORM_NAV, TENANT_NAV, visibleNav } from '../src/app/shell/nav';

// The menu each kind of user gets (docs/ui-polish/role-matrix.md). Permissions mirror backend/src/core/authz/roles.ts.
const MEMBER = ['academic.read', 'profile.read_own', 'ailab.use'];
const ADMIN = [
  ...MEMBER,
  'course.read',
  'member.read',
  'import.run',
  'academic.manage',
  'report.view',
  'gradebook.approve',
  'gradescale.manage',
  'audit.read',
  'tenant.manage',
  'ailab.manage',
  'training.manage',
  'skill.manage',
  'reward.manage',
  'certificate.read',
  'notification.settings.manage',
  'email.suppression.manage',
  'privacy.erasure.approve',
];

function labels(perms: string[], participations: string[], platform = false): string[] {
  const set = new Set(perms);
  const caps = capabilitiesOf(participations, true, set.has('tenant.manage'));
  return visibleNav(platform ? PLATFORM_NAV : TENANT_NAV, (p) => set.has(p), caps).flatMap((g) =>
    g.items.map((n) => n.label),
  );
}

const LEARNER_ONLY = [
  'My programs',
  'Achievements',
  'Leaderboards',
  'My certificates',
  'My career path',
];

describe('menu by kind of user', () => {
  it('a learner gets the learning groups and the practice lab, nothing for staff', () => {
    const l = labels(MEMBER, ['learner']);
    for (const x of LEARNER_ONLY) expect(l).toContain(x);
    expect(l).toContain('AI Skills Lab');
    expect(l).not.toContain('Teaching dashboard');
    expect(l).not.toContain('Members');
    expect(l).not.toContain('AI lab summary');
  });

  it('a new member who is in no course yet still finds the learning pages', () => {
    expect(labels(MEMBER, [])).toContain('My programs');
  });

  it('teaching staff get the teaching entries and none of the learner ones', () => {
    const l = labels(MEMBER, ['instructor']);
    expect(l).toEqual(
      expect.arrayContaining(['Home', 'Teaching dashboard', 'Grading queue', 'Batch analytics']),
    );
    for (const x of LEARNER_ONLY) expect(l).not.toContain(x);
    expect(l).not.toContain('AI Skills Lab');
    expect(l).not.toContain('Members');
  });

  it('an administrator who only administers sees no learner entries, but the college ones', () => {
    const l = labels(ADMIN, []);
    for (const x of LEARNER_ONLY) expect(l).not.toContain(x);
    expect(l).not.toContain('AI Skills Lab');
    expect(l).not.toContain('Teaching dashboard');
    expect(l).toEqual(
      expect.arrayContaining([
        'Members',
        'College dashboard',
        'Training programs',
        'AI lab summary',
        'College settings',
      ]),
    );
  });

  it('a person who both teaches and learns gets both sets', () => {
    const l = labels(MEMBER, ['assistant', 'learner']);
    expect(l).toContain('Grading queue');
    expect(l).toContain('Achievements');
  });

  it('the platform administrator gets the platform menu only', () => {
    const l = labels(
      ['platform.tenant.read', 'platform.usage.read', 'platform.audit.read'],
      [],
      true,
    );
    expect(l).toEqual(['Overview', 'Colleges', 'Usage', 'Audit log']);
  });
});
