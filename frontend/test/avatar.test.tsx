import { render, screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { Avatar, avatarVariantOf } from '../src/shared/ui/avatar';
import { API, server } from './server';

// Step 19: a person is a circle with a photo or the default figure, never initials in a square.

describe('Avatar', () => {
  it('shows the default figure (no letters) when there is no photo', () => {
    const { container } = render(<Avatar name="Dr. Meena Raghavan" variant="staff" size={40} />);
    expect(screen.getByRole('img', { name: 'Dr. Meena Raghavan' })).toBeTruthy();
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.textContent).toBe('');
  });

  it('shows the photo, and falls back to the figure when it cannot be loaded', async () => {
    const { container } = render(<Avatar name="A B" src="/api/users/x/avatar?v=1" size={32} />);
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/api/users/x/avatar?v=1');
    img?.dispatchEvent(new Event('error'));
    await waitFor(() => expect(container.querySelector('img')).toBeNull());
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('is hidden from assistive technology when the name is printed beside it', () => {
    const { container } = render(<Avatar name="Somebody" decorative />);
    expect(container.querySelector('[role="img"]')).toBeNull();
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });

  it('chooses the variant from the role label', () => {
    expect(avatarVariantOf('Institution administrator')).toBe('staff');
    expect(avatarVariantOf('Platform administrator')).toBe('staff');
    expect(avatarVariantOf('Teaching staff')).toBe('faculty');
    expect(avatarVariantOf('Learner')).toBe('learner');
    expect(avatarVariantOf('Member')).toBe('learner');
  });
});

describe('the photo endpoints are typed', () => {
  it('answers with url and version', async () => {
    server.use(
      http.get(`${API}/me/avatar`, () =>
        HttpResponse.json({ url: '/api/users/u/avatar?v=3', version: 3 }),
      ),
    );
    const { getMyAvatar } = await import('../src/features/me/avatar.api');
    expect(await getMyAvatar()).toEqual({ url: '/api/users/u/avatar?v=3', version: 3 });
  });
});
