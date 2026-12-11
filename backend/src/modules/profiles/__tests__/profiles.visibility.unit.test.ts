import { describe, expect, it } from 'vitest';
import { completenessOf, EMPTY_DETAILS, redactFor } from '../profiles.visibility';

const student = {
  profileType: 'student' as const,
  registerNumber: '21CS001',
  employeeId: null,
  designation: null,
  departmentId: 'd',
  batchId: 'b',
  sectionId: 's',
};

describe('completeness', () => {
  it('names the required fields that are missing, by profile type', () => {
    const c = completenessOf({ ...student, registerNumber: null, sectionId: null }, EMPTY_DETAILS);
    expect(c.requiredMissing).toEqual(['Register number', 'Section']);
    const f = completenessOf(
      {
        profileType: 'faculty',
        registerNumber: null,
        employeeId: 'E1',
        designation: null,
        departmentId: 'd',
      },
      EMPTY_DETAILS,
    );
    expect(f.requiredMissing).toEqual(['Designation']);
  });

  it('a person with no profile has nothing required done and 0 percent', () => {
    const c = completenessOf(null, EMPTY_DETAILS);
    expect(c.percent).toBe(0);
    expect(c.requiredMissing).toEqual(['Profile set up by the college']);
  });

  it('counts optional fields in the percentage and lists them', () => {
    const base = completenessOf(student, EMPTY_DETAILS);
    expect(base.requiredMissing).toEqual([]);
    const more = completenessOf(student, {
      ...EMPTY_DETAILS,
      githubUrl: 'https://github.com/x',
      skills: ['SQL'],
    });
    expect(more.percent).toBeGreaterThan(base.percent);
    expect(more.optionalMissing).not.toContain('GitHub');
    expect(more.optionalMissing).toContain('LinkedIn');
  });

  it('profile type changes which fields are asked for, never what anyone may do', () => {
    const asStaff = completenessOf(
      { ...student, profileType: 'staff', employeeId: 'E1', designation: 'Clerk' },
      EMPTY_DETAILS,
    );
    expect(asStaff.requiredMissing).toEqual([]);
  });
});

describe('what the viewer sees', () => {
  const card = {
    phone: '+91 98765 43210',
    details: {
      ...EMPTY_DETAILS,
      personalEmail: 'me@example.org',
      about: 'Hello',
      visibleToStaff: false,
    },
  };
  it('the owner always sees their own phone and e-mail', () => {
    const c = redactFor('self', card);
    expect(c.phone).toBe('+91 98765 43210');
    expect(c.details.personalEmail).toBe('me@example.org');
  });
  it('staff do not see the personal phone and e-mail once the owner switched them off, but see the rest', () => {
    const c = redactFor('staff', card);
    expect(c.phone).toBeNull();
    expect(c.details.personalEmail).toBeNull();
    expect(c.details.about).toBe('Hello');
  });
  it('staff see them while the owner leaves them visible (the default)', () => {
    const c = redactFor('staff', { ...card, details: { ...card.details, visibleToStaff: true } });
    expect(c.phone).toBe('+91 98765 43210');
    expect(c.details.personalEmail).toBe('me@example.org');
  });
});
