import { useEffect, useRef, useState } from 'react';
import { LOGIN_PHOTOS, SLIDE_MS, SLIDES } from './loginPhotos';

// The picture panel of the sign-in screens (a lazy chunk: phones never load it): a slideshow of photographs under a dark vignette with a
// kicker, a headline and one dot per slide. No branding on the panel. It advances every 5 s with an 800 ms cross-fade; it stops while the
// pointer or the keyboard focus is inside it, while the tab is hidden, and for good with reduced motion (the dots still work). Only the first
// photo is requested at once; the others after the page was idle.

export function AuthAside() {
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [idle, setIdle] = useState(false);
  const reduced = useRef(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const [motionOff, setMotionOff] = useState(reduced.current);

  useEffect(() => {
    const q = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!q) return;
    const on = () => setMotionOff(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  useEffect(() => {
    const on = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  useEffect(() => {
    const go = () => setIdle(true);
    const run = () => {
      if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 4000 });
      else globalThis.setTimeout(go, 1500);
    };
    if (document.readyState === 'complete') run();
    else {
      window.addEventListener('load', run, { once: true });
      return () => window.removeEventListener('load', run);
    }
  }, []);
  useEffect(() => {
    if (motionOff || held || hidden) return;
    const id = window.setInterval(() => setIndex((n) => (n + 1) % SLIDES.length), SLIDE_MS);
    return () => window.clearInterval(id);
  }, [motionOff, held, hidden]);

  const slide = SLIDES[index] ?? SLIDES[0];
  const photo = LOGIN_PHOTOS[index % Math.max(LOGIN_PHOTOS.length, 1)];
  return (
    <aside
      className="auth-aside"
      aria-label="About this sign-in"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false);
      }}
    >
      {LOGIN_PHOTOS.map((p, n) =>
        n === 0 || idle ? (
          <img
            key={p.src}
            src={p.src}
            srcSet={`${p.src720} 720w, ${p.src} 1200w`}
            sizes="(min-width: 900px) 520px, 100vw"
            alt=""
            width={p.width}
            height={p.height}
            decoding="async"
            fetchPriority={n === 0 ? 'high' : 'low'}
            data-active={n === index % LOGIN_PHOTOS.length}
            className="auth-aside-img"
          />
        ) : null,
      )}
      <div className="auth-aside-shade" aria-hidden="true" />
      <div className="auth-aside-copy">
        <p className="auth-aside-kicker">{slide?.kicker}</p>
        <p className="auth-aside-headline">{slide?.headline}</p>
        <div className="auth-aside-dots">
          {SLIDES.map((s, n) => (
            <button
              key={s.kicker}
              type="button"
              aria-label={`Show photo ${n + 1} of ${SLIDES.length}`}
              aria-pressed={n === index}
              onClick={() => setIndex(n)}
              className="auth-aside-dot"
              data-on={n === index}
            />
          ))}
        </div>
        {photo?.credit && <p className="auth-aside-credit">{photo.credit}</p>}
      </div>
    </aside>
  );
}
