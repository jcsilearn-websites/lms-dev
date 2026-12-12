// The four faces of the sign-in screen (Step 19). The tabs are presentational only: every role signs in with the same email and
// password whichever tab is selected, nothing here restricts anything. Images: public/brand/login/<id>.svg (original illustrations;
// real photographs go in the same place, docs/ui-polish/login-images.md).

export type AudienceId = 'student' | 'faculty' | 'administrator' | 'platform';

export interface Audience {
  id: AudienceId;
  label: string;
  kicker: string;
  headline: string;
  image: string;
  /** what the picture shows, for the (decorative) image's description */
  alt: string;
}

export const AUDIENCES: Record<AudienceId, Audience> = {
  student: {
    id: 'student',
    label: 'Student',
    kicker: 'STUDENT',
    headline: 'Continue where you left off',
    image: '/brand/login/student.svg',
    alt: '',
  },
  faculty: {
    id: 'faculty',
    label: 'Faculty',
    kicker: 'FACULTY',
    headline: 'Your classes, ready when you are',
    image: '/brand/login/faculty.svg',
    alt: '',
  },
  administrator: {
    id: 'administrator',
    label: 'Administrator',
    kicker: 'ADMINISTRATION',
    headline: 'Your college at a glance',
    image: '/brand/login/administrator.svg',
    alt: '',
  },
  platform: {
    id: 'platform',
    label: 'Platform',
    kicker: 'PLATFORM',
    headline: 'Every college, one console',
    image: '/brand/login/platform.svg',
    alt: '',
  },
};

export const TAB_ORDER: AudienceId[] = ['student', 'faculty', 'administrator'];

const KEY = 'lms:login-audience';

export function rememberedAudience(): AudienceId {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'student' || v === 'faculty' || v === 'administrator') return v;
  } catch {
    // storage blocked: the default
  }
  return 'student';
}

export function rememberAudience(id: AudienceId): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // storage blocked: nothing to remember
  }
}
