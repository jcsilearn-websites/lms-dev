import type {
  OwnProfileFull,
  ProfileCard,
  UpdateProfileDetailsRequest,
} from '@lms/backend/contracts';
import { api } from '../../shared/api/client';

export const profileKeys = {
  own: ['me', 'profile', 'full'] as const,
  card: (userId: string, offeringId?: string) =>
    ['profile-card', offeringId ?? 'college', userId] as const,
};

export const getOwnProfile = (signal?: AbortSignal) =>
  api<OwnProfileFull>('/me/profile/details', { signal });

export const saveOwnProfile = (body: UpdateProfileDetailsRequest) =>
  api<OwnProfileFull>('/me/profile/details', { method: 'PATCH', body });

/** A card for staff: through the class when there is one (instructors and assistants), else the college route (administrators). */
export const getProfileCard = (
  userId: string,
  offeringId: string | undefined,
  signal?: AbortSignal,
) =>
  api<ProfileCard>(
    offeringId
      ? `/offerings/${offeringId}/participants/${userId}/profile`
      : `/members/${userId}/profile/card`,
    { signal },
  );
