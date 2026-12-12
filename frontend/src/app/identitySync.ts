import type { MeResponse } from '@lms/backend/contracts';
import type { QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import { fetchMe, meKey } from '../features/auth/auth.api';
import { ApiError } from '../shared/api/client';
import { toast } from '../shared/ui/toast';
import { safeRedirect } from '../shared/utils/redirect';

// Identity-safe tabs (ADR 0040). A browser keeps ONE session cookie per college address, so signing in as somebody else in a
// second tab changes who the FIRST tab's requests run as, while its menu and cached /auth/me still show the previous person.
// This module (a lazy chunk, started after the first render) closes that gap: whenever a tab becomes visible or gets focus,
// or another tab says "the identity changed", it asks /auth/me and compares WHO and WHERE (user id + college) with what the tab
// holds. A difference clears everything cached, shows the new person's Home and says so. Never one person's menu with another
// person's data.

const CHANNEL = 'lms-identity';
const STORAGE_KEY = 'lms:identity-changed';
const MIN_GAP_MS = 1500;

const signature = (me: MeResponse | null | undefined): string =>
  me ? `${me.user.id}|${me.tenant?.id ?? 'platform'}` : '';

const NOTICE_KEY = 'lms:identity-notice';

export function startIdentitySync(queryClient: QueryClient, router: AnyRouter): () => void {
  try {
    const who = sessionStorage.getItem(NOTICE_KEY);
    if (who) {
      sessionStorage.removeItem(NOTICE_KEY);
      toast.success(`You are now signed in as ${who}.`);
    }
  } catch {
    /* storage blocked */
  }
  let checking = false;
  let lastCheck = 0;
  let channel: BroadcastChannel | null = null;
  try {
    channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
  } catch {
    channel = null;
  }

  const announce = () => {
    try {
      channel?.postMessage('changed');
      // fallback for browsers without BroadcastChannel: a storage event reaches the OTHER tabs only
      localStorage.setItem(STORAGE_KEY, String(Date.now()));
    } catch {
      // blocked storage: the focus check still catches it
    }
  };

  async function check(force: boolean): Promise<void> {
    const held = queryClient.getQueryData<MeResponse>(meKey);
    if (!held || checking) return; // not signed in in this tab: nothing can be mixed up
    const now = Date.now();
    if (!force && now - lastCheck < MIN_GAP_MS) return;
    checking = true;
    lastCheck = now;
    try {
      let fresh: MeResponse | null;
      try {
        fresh = await fetchMe();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) fresh = null;
        else return; // offline or a server problem: keep what the tab has
      }
      if (signature(fresh) === signature(held)) {
        if (fresh) queryClient.setQueryData(meKey, fresh); // permissions may have changed
        return;
      }
      queryClient.clear();
      if (!fresh) {
        const here = router.state.location;
        const back = safeRedirect(here.pathname + (here.searchStr ?? ''));
        await router.navigate({
          to: '/login',
          search: back ? { redirect: back } : {},
          replace: true,
        });
        return;
      }
      // a different person: the cleanest way to leave nothing of the old one on screen is a fresh page load
      try {
        sessionStorage.setItem(NOTICE_KEY, fresh.user.displayName);
      } catch {
        /* storage blocked: the page still reloads, only the notice is lost */
      }
      window.location.assign('/');
    } finally {
      checking = false;
    }
  }

  const onVisible = () => {
    if (document.visibilityState === 'visible') void check(false);
  };
  const onFocus = () => void check(false);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) void check(true);
  };
  const onMessage = () => void check(true);

  // tell the other tabs when THIS tab's signed-in person changes (a sign-in, an accepted hand-off, a sign-out)
  let announced = signature(queryClient.getQueryData<MeResponse>(meKey));
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.query.queryKey[0] !== 'me' || event.query.queryKey.length !== 1) return;
    const sig = signature(event.query.state.data as MeResponse | undefined);
    if (sig === announced) return;
    announced = sig;
    announce();
  });

  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onFocus);
  window.addEventListener('storage', onStorage);
  channel?.addEventListener('message', onMessage);
  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('storage', onStorage);
    channel?.removeEventListener('message', onMessage);
    channel?.close();
  };
}
