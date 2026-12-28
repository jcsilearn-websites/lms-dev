// @vitest-environment-options {"url": "http://localhost:5173/"}
import type { CommonCollege } from '@lms/backend/contracts';
import { screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from './render';
import { API, errorBody, server } from './server';

// The common sign-in page (main address, docs/adr/0027-common-login.md): password, the second step, then the colleges.

const college = (n: number): CommonCollege => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  slug: `college-${n}`,
  displayName: `College ${n}`,
  primaryColor: '#2563eb',
});
const assign = vi.fn();
const REAL = window.location;

beforeEach(() => {
  assign.mockReset();
  localStorage.clear();
  vi.stubGlobal('location', {
    href: REAL.href,
    protocol: REAL.protocol,
    hostname: REAL.hostname,
    port: REAL.port,
    pathname: REAL.pathname,
    search: REAL.search,
    hash: REAL.hash,
    origin: REAL.origin,
    assign,
  });
});
afterEach(() => vi.unstubAllGlobals());

const signIn = async (
  user: ReturnType<typeof renderApp>['user'],
  password = 'correct horse battery',
) => {
  await user.type(await screen.findByLabelText('Email address'), 'sol@alpha.test');
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
};
const chooseHandler = (calls: unknown[] = []) =>
  http.post(`${API}/auth/common/choose`, async ({ request }) => {
    calls.push(await request.json());
    return HttpResponse.json({
      redirectUrl: 'http://college-1.localhost:5173/auth/handoff?code=c#n=n',
    });
  });

describe('the common sign-in page', () => {
  it('opens on / and shows the sign-in form without a college', async () => {
    renderApp('/');
    expect(await screen.findByLabelText('Email address')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('one college: continues by itself to the address the server named', async () => {
    const chosen: unknown[] = [];
    server.use(
      http.post(`${API}/auth/common/login`, () =>
        HttpResponse.json({ step: 'select', colleges: [college(1)] }),
      ),
      chooseHandler(chosen),
    );
    const { user } = renderApp('/login');
    await signIn(user);
    expect(await screen.findByText(/Taking you to College 1/)).toBeInTheDocument();
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        'http://college-1.localhost:5173/auth/handoff?code=c#n=n',
      ),
    );
    expect(chosen).toEqual([{ tenantId: college(1).id }]);
  });

  it('several colleges: a picker with the last used one preselected, and the choice goes to the server', async () => {
    localStorage.setItem('lms:last-college', college(2).id);
    const chosen: unknown[] = [];
    server.use(
      http.post(`${API}/auth/common/login`, () =>
        HttpResponse.json({ step: 'select', colleges: [college(1), college(2)] }),
      ),
      chooseHandler(chosen),
    );
    const { user } = renderApp('/login');
    await signIn(user);
    expect(await screen.findByRole('heading', { name: 'Choose your college' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /College 2/ })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: /College 1/ }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(chosen).toEqual([{ tenantId: college(1).id }]);
    expect(localStorage.getItem('lms:last-college')).toBe(college(1).id);
  });

  it('a blocked storage does not break the picker', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    server.use(
      http.post(`${API}/auth/common/login`, () =>
        HttpResponse.json({ step: 'select', colleges: [college(1), college(2)] }),
      ),
    );
    const { user } = renderApp('/login');
    await signIn(user);
    expect(await screen.findByRole('radio', { name: /College 1/ })).toBeChecked();
    vi.restoreAllMocks();
  });

  it('no college: a friendly message and a way back', async () => {
    server.use(
      http.post(`${API}/auth/common/login`, () =>
        HttpResponse.json({ step: 'select', colleges: [] }),
      ),
    );
    const { user } = renderApp('/login');
    await signIn(user);
    expect(await screen.findByText(/not an active member of any college yet/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(await screen.findByLabelText('Email address')).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it('a wrong password shows the one generic error and no college', async () => {
    server.use(
      http.post(`${API}/auth/common/login`, () =>
        HttpResponse.json(errorBody('invalid_credentials', 'Invalid email or password'), {
          status: 401,
        }),
      ),
    );
    const { user } = renderApp('/login');
    await signIn(user, 'wrong password 123');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Wrong email or password/);
    expect(assign).not.toHaveBeenCalled();
  });

  it('the second step goes to the common route, then lists the colleges', async () => {
    const sent: unknown[] = [];
    server.use(
      http.post(`${API}/auth/common/login`, () =>
        HttpResponse.json({ step: 'totp' }, { status: 202 }),
      ),
      http.post(`${API}/auth/common/mfa/verify`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ step: 'select', colleges: [college(1), college(2)] });
      }),
    );
    const { user } = renderApp('/login');
    await signIn(user);
    await user.type(await screen.findByLabelText('Code from your authenticator app'), '123456');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Choose your college' })).toBeInTheDocument();
    expect(sent).toEqual([{ code: '123456' }]);
  });
});
