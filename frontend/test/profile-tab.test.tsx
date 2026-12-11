import type { OwnProfileFull } from '@lms/backend/contracts';
import { screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render';
import { API, memberMe, mockSignedIn, server, studentProfile } from './server';

// Step 18: the Profile tab. The college's fields are read-only and say who changes them; the member's own fields save only what
// changed; a bad link is refused before anything is sent; the visibility choice is explained in words.

const details = {
  currentYear: null,
  personalEmail: null,
  linkedinUrl: null,
  githubUrl: null,
  portfolioUrl: null,
  resumeUrl: null,
  skills: [],
  careerGoal: null,
  qualification: null,
  specialisation: null,
  yearsExperience: null,
  officeLocation: null,
  officeHours: null,
  researchInterests: null,
  orcid: null,
  scholarUrl: null,
  about: null,
  visibleToStaff: true,
};
const own = (over: Partial<OwnProfileFull> = {}): OwnProfileFull => ({
  profile: studentProfile(memberMe.user.id),
  details,
  completeness: { percent: 40, requiredMissing: ['career goal'], optionalMissing: ['about'] },
  ...over,
});

describe('My account, Profile tab', () => {
  it('shows the college fields as read-only, names the missing required field and saves what changed', async () => {
    mockSignedIn(memberMe);
    let sent: unknown = null;
    server.use(
      http.get(`${API}/me/profile/details`, () => HttpResponse.json(own())),
      http.patch(`${API}/me/profile/details`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(own({ details: { ...details, careerGoal: 'Data engineer' } }));
      }),
    );
    const { user } = renderApp('/me');
    expect(await screen.findByText('R-1')).toBeInTheDocument();
    expect(screen.getByText(/ask your college administrator/i)).toBeInTheDocument();
    expect(screen.getAllByText(/career goal/i).length).toBeGreaterThan(1); // the chip and the field
    const save = screen.getByRole('button', { name: 'Save profile' });
    expect(save).toBeDisabled(); // nothing changed yet
    await user.type(screen.getByLabelText('Career goal'), 'Data engineer');
    await user.click(save);
    await waitFor(() => expect(sent).toMatchObject({ careerGoal: 'Data engineer' }));
  });

  it('refuses a link that is not https before anything is sent', async () => {
    mockSignedIn(memberMe);
    let calls = 0;
    server.use(
      http.get(`${API}/me/profile/details`, () => HttpResponse.json(own())),
      http.patch(`${API}/me/profile/details`, () => {
        calls += 1;
        return HttpResponse.json(own());
      }),
    );
    const { user } = renderApp('/me');
    await screen.findByText('R-1');
    await user.type(screen.getByLabelText('GitHub'), 'http://github.com/x');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText(/starting with https/i)).toBeInTheDocument();
    expect(calls).toBe(0);
  });
});
