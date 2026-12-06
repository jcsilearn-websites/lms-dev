import { screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderApp } from './render';
import { API, adminMe, errorBody, mockSignedIn, mockSignedOut, server } from './server';

// The landing of the common sign-in on a college host: the code leaves the address bar at once, the pair is exchanged once.

beforeEach(() => window.history.replaceState(null, '', '/'));

describe('the handoff landing', () => {
  it('exchanges the code and nonce once, removes the code from the address and opens the college', async () => {
    mockSignedOut();
    const calls: unknown[] = [];
    server.use(
      http.post(`${API}/auth/handoff/exchange`, async ({ request }) => {
        calls.push(await request.json());
        mockSignedIn(adminMe);
        return HttpResponse.json(adminMe);
      }),
    );
    window.history.replaceState(null, '', '/auth/handoff?code=THECODE#n=THENONCE');
    const { router } = renderApp('/auth/handoff?code=THECODE');
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(calls).toEqual([{ code: 'THECODE', nonce: 'THENONCE' }]);
    expect(window.location.href).not.toContain('THECODE');
    expect(window.location.href).not.toContain('THENONCE');
  });

  it('a refused code shows the error and a sign-in-again link, and never loops', async () => {
    mockSignedOut();
    let calls = 0;
    server.use(
      http.post(`${API}/auth/handoff/exchange`, () => {
        calls += 1;
        return HttpResponse.json(errorBody('handoff_invalid', 'This sign-in is not valid'), {
          status: 401,
        });
      }),
    );
    window.history.replaceState(null, '', '/auth/handoff?code=OLD#n=N');
    renderApp('/auth/handoff?code=OLD');
    expect(await screen.findByText(/expired or was already used/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in again' })).toBeInTheDocument();
    expect(calls).toBe(1);
  });

  it('without a code or a nonce nothing is sent', async () => {
    mockSignedOut();
    let calls = 0;
    server.use(
      http.post(`${API}/auth/handoff/exchange`, () => {
        calls += 1;
        return HttpResponse.json({});
      }),
    );
    renderApp('/auth/handoff');
    expect(await screen.findByText(/expired or was already used/)).toBeInTheDocument();
    expect(calls).toBe(0);
  });
});
