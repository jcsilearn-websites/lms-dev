import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Book } from './Book';
import { videoAllowed } from './videoAllowed';
import './scenery.css';

// The picture behind the sign-in screens: a chunk of its own, asked for after the first paint (AuthLayout), so the form never
// waits for it. A video when the build found one (login-video.ts) and this device should have it; otherwise the CSS book.

function useTabHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.visibilityState === 'hidden');
  useEffect(() => {
    const onChange = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return hidden;
}

export default function AuthScenery({ video = __LOGIN_VIDEO__ }): ReactNode {
  const paused = useTabHidden();
  const [allowed] = useState(() => video !== null && videoAllowed());
  if (video && allowed) return <BackgroundVideo video={video} paused={paused} />;
  return <Book paused={paused} />;
}

function BackgroundVideo({
  video,
  paused,
}: {
  video: NonNullable<typeof __LOGIN_VIDEO__>;
  paused: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (paused) {
      el.pause();
      return;
    }
    el.muted = true;
    // refused autoplay leaves the poster, which is fine
    void el.play()?.catch(() => {});
  }, [paused]);
  return (
    <div className="login-video" aria-hidden="true">
      <video ref={ref} muted loop playsInline preload="auto" poster={video.poster} tabIndex={-1}>
        {video.sources.map((s) => (
          <source key={s.src} src={s.src} type={s.type} />
        ))}
      </video>
    </div>
  );
}
