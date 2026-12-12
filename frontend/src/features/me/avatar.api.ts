import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hostKind } from '../../app/host';
import { api } from '../../shared/api/client';

// The signed-in person's own profile photo (ADR 0041). The address carries the photo's version, so a new photo is a new address and
// every place that shows the person (the top bar, the menu, the welcome panel, the account page) changes together when this cache
// entry is set: nothing is refetched, nothing is stale.

export interface MyAvatar {
  url: string | null;
  version: number | null;
}

export const avatarKey = ['me', 'avatar'] as const;

export const getMyAvatar = (signal?: AbortSignal) => api<MyAvatar>('/me/avatar', { signal });
export const setMyAvatar = (image: string) =>
  api<MyAvatar>('/me/avatar', { method: 'PUT', body: { image } });
export const removeMyAvatar = () => api<MyAvatar>('/me/avatar', { method: 'DELETE' });

/** The caller's photo. Never an error to the page: without an answer the default figure is shown. */
export function useMyAvatar() {
  return useQuery({
    queryKey: avatarKey,
    queryFn: ({ signal }) => getMyAvatar(signal),
    staleTime: 10 * 60_000,
    retry: false,
    refetchOnMount: false,
    enabled: hostKind !== 'common',
  });
}

/** After a change: set the answer, and let every list that shows people fetch their photos again. */
export function useAvatarUpdated() {
  const qc = useQueryClient();
  return (a: MyAvatar) => {
    qc.setQueryData(avatarKey, a);
    // lists of people (members, class lists, gradebook rows, boards) carry no photo of their own yet: nothing else to refresh
  };
}
