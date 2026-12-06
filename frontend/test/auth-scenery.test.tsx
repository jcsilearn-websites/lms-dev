// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findLoginVideo } from '../login-video';
import AuthScenery from '../src/features/auth/scenery/AuthScenery';
import { videoAllowed } from '../src/features/auth/scenery/videoAllowed';

// The picture behind the sign-in screens: a video the build found over the still poster; paused while nobody looks.

const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
};

/** A window that answers the given media queries with yes. */
const win = (yes: string[], saveData?: boolean) =>
  ({
    matchMedia: (q: string) => ({ matches: yes.includes(q) }),
    navigator: { connection: saveData === undefined ? undefined : { saveData } },
  }) as unknown as Window;

const WIDE = '(min-width: 1024px)';
const video = {
  sources: [{ src: '/brand/login-bg.mp4', type: 'video/mp4' }],
  poster: '/brand/login-bg-poster.jpg',
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setHidden(false);
});

describe('sign-in scenery', () => {
  it('plays a video only on a wide screen without a wish for less data or motion', () => {
    expect(videoAllowed(win([WIDE]))).toBe(true);
    expect(videoAllowed(win([WIDE], false))).toBe(true);
    expect(videoAllowed(win([]))).toBe(false);
    expect(videoAllowed(win([WIDE], true))).toBe(false);
    expect(videoAllowed(win([WIDE, '(prefers-reduced-motion: reduce)']))).toBe(false);
    expect(videoAllowed(win([WIDE, '(prefers-reduced-data: reduce)']))).toBe(false);
  });

  it('shows the video the build found, muted, looping and inline, with its poster', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === WIDE }));
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const { container } = render(<AuthScenery video={video} />);
    const el = container.querySelector('video') as HTMLVideoElement;
    expect(el.muted).toBe(true);
    expect(el.loop).toBe(true);
    expect(el).toHaveAttribute('playsinline');
    expect(el).toHaveAttribute('poster', video.poster);
    expect(play).toHaveBeenCalled();
    setHidden(true);
    expect(pause).toHaveBeenCalled();
  });

  it('draws nothing where a video is not wanted: the poster behind the page stays', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const { container } = render(<AuthScenery video={video} />);
    expect(container.querySelector('video')).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it('the stage is a still poster from the first paint (no script), in light colours', () => {
    const css = readFileSync('src/index.css', 'utf8');
    expect(css).toMatch(/\.auth-stage[\s\S]*?url\("\/brand\/login-bg-poster-sm\.webp"\)/);
    expect(readFileSync('index.html', 'utf8')).not.toContain('login-bg-poster'); // a preload would cost every other page its bandwidth
  });

  it('the build looks for the video files and insists on a poster', () => {
    const dir = mkdtempSync(join(tmpdir(), 'login-video-'));
    try {
      mkdirSync(join(dir, 'brand'));
      expect(findLoginVideo(dir)).toBeNull();
      writeFileSync(join(dir, 'brand', 'login-bg.mp4'), 'x');
      expect(() => findLoginVideo(dir)).toThrow(/poster/);
      writeFileSync(join(dir, 'brand', 'login-bg-poster.jpg'), 'x');
      writeFileSync(join(dir, 'brand', 'login-bg.webm'), 'x');
      expect(findLoginVideo(dir)).toEqual({
        sources: [
          { src: '/brand/login-bg.webm', type: 'video/webm' },
          { src: '/brand/login-bg.mp4', type: 'video/mp4' },
        ],
        poster: '/brand/login-bg-poster.jpg',
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
