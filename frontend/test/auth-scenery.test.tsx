// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findLoginVideo } from '../login-video';
import AuthScenery from '../src/features/auth/scenery/AuthScenery';
import { videoAllowed } from '../src/features/auth/scenery/videoAllowed';

// The picture behind the sign-in screens: the CSS book, or a video the build found; paused while nobody looks.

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
  it('draws the book and holds it still while the tab is hidden', () => {
    render(<AuthScenery video={null} />);
    const book = screen.getByTestId('book-scene');
    expect(book).not.toHaveAttribute('data-paused');
    setHidden(true);
    expect(book).toHaveAttribute('data-paused');
    setHidden(false);
    expect(book).not.toHaveAttribute('data-paused');
  });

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
    expect(screen.queryByTestId('book-scene')).toBeNull();
  });

  it('falls back to the book where a video is not wanted', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const { container } = render(<AuthScenery video={video} />);
    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByTestId('book-scene')).toBeInTheDocument();
  });

  it('only moves transform and opacity, and holds everything still for reduced motion', () => {
    const css = readFileSync('src/features/auth/scenery/scenery.css', 'utf8');
    for (const frames of css.matchAll(/@keyframes [a-z-]+ \{([\s\S]*?)\n\}/g)) {
      const props = [...(frames[1] as string).matchAll(/^\s+([a-z-]+):/gm)].map((m) => m[1]);
      expect(props.length).toBeGreaterThan(0);
      expect(props.filter((p) => p !== 'transform' && p !== 'opacity')).toEqual([]);
    }
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation: none !important/);
  });

  it('never fades the turning page itself: that would flatten it and show its front mirrored', () => {
    const css = readFileSync('src/features/auth/scenery/scenery.css', 'utf8');
    const turning = css.match(/^\.book-turn \{([^}]*)\}/m)?.[1] ?? '';
    expect(turning).toContain('transform-style: preserve-3d');
    expect(turning).not.toMatch(/opacity/);
    const frames = css.match(/@keyframes book-turn \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(frames).toContain('rotateY');
    expect(frames).not.toMatch(/opacity/);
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
