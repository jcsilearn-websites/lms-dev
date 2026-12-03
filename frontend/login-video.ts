// A real video behind the sign-in screens is optional (docs/ui-review/README.md "A video behind the sign-in screens"). The build
// looks for the files once: the app never asks the server for a file that may not be there.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface LoginVideo {
  /** in the order the browser should try them */
  sources: { src: string; type: string }[];
  poster: string;
}

const VIDEOS = [
  ['login-bg.webm', 'video/webm'],
  ['login-bg.mp4', 'video/mp4'],
] as const;
const POSTERS = ['login-bg-poster.jpg', 'login-bg-poster.webp', 'login-bg-poster.png'];

/** What public/brand offers; null = no video, the CSS book is drawn. A video without a poster image stops the build. */
export function findLoginVideo(publicDir: URL | string): LoginVideo | null {
  const root = typeof publicDir === 'string' ? publicDir : fileURLToPath(publicDir);
  const has = (name: string) => existsSync(`${root}/brand/${name}`);
  const sources = VIDEOS.filter(([name]) => has(name)).map(([name, type]) => ({
    src: `/brand/${name}`,
    type,
  }));
  if (sources.length === 0) return null;
  const poster = POSTERS.find(has);
  if (!poster) {
    throw new Error(
      'public/brand has a login-bg video but no poster: add login-bg-poster.jpg (or .webp / .png)',
    );
  }
  return { sources, poster: `/brand/${poster}` };
}
