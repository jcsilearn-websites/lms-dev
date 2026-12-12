// The photographs of the sign-in slideshow (Step 20). They are real stock photographs of people learning and teaching, the SAME for everybody
// (no per-role pictures). The list is EMPTY until the owner adds them: the panel then shows its neutral dark gradient and still rotates its
// captions. To add them: put slide-1.webp ... slide-6.webp (1200 px wide, <= 130 KB) and slide-1-720.webp ... in public/brand/login/, list them
// here in this order, and record photographer, page and licence in docs/ui-polish/image-credits.md (instructions: docs/ui-polish/login-images.md).

export interface LoginPhoto {
  /** the 1200 px file */
  src: string;
  /** the 720 px file */
  src720: string;
  width: number;
  height: number;
  /** a short credit shown at the foot of the panel when the source asks for it ("Photo: Name / Unsplash"), else omit */
  credit?: string;
}

export const LOGIN_PHOTOS: readonly LoginPhoto[] = [];

export interface Slide {
  kicker: string;
  headline: string;
}

/** Neutral, not role-based: the same six captions for everyone. */
export const SLIDES: readonly Slide[] = [
  { kicker: 'LEARN', headline: 'Learn at your own pace' },
  { kicker: 'TEACH', headline: 'Everything your class needs, in one place' },
  { kicker: 'TOGETHER', headline: 'Progress you can see' },
  { kicker: 'CAREER', headline: 'Skills that employers ask for' },
  { kicker: 'PRACTISE', headline: 'Hands-on work, marked fairly' },
  { kicker: 'GROW', headline: 'From first lesson to first job' },
];

export const SLIDE_MS = 5000;
