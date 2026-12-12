import { useEffect, useState } from 'react';
import { Logo } from '../../shared/ui/brand';
import { AUDIENCES, type AudienceId, TAB_ORDER } from './audiences';

// The picture panel of the sign-in screens (a lazy chunk: phones never load it). One picture per audience under a dark vignette,
// the logo small at the top left, a kicker, a headline and three dots at the bottom. Every picture is in the page, stacked, and the
// selected one is shown (a short cross-fade; none with reduced motion), so the active image is requested first and the others only
// when a tab is hovered, focused or chosen.

export function AuthAside({
  audience,
  selectable,
  onSelect,
  warm,
}: {
  audience: AudienceId;
  selectable: boolean;
  onSelect: (id: AudienceId) => void;
  /** audiences whose picture may be fetched now */
  warm: ReadonlySet<AudienceId>;
}) {
  const [loaded, setLoaded] = useState<ReadonlySet<AudienceId>>(new Set());
  useEffect(() => {
    setLoaded((s) => (s.has(audience) ? s : new Set(s).add(audience)));
  }, [audience]);
  const a = AUDIENCES[audience];
  return (
    <aside
      className="auth-aside"
      role="banner"
      aria-label="About this sign-in"
      data-audience={audience}
    >
      {(Object.keys(AUDIENCES) as AudienceId[]).map((id) => {
        const wanted = id === audience || warm.has(id) || loaded.has(id);
        return wanted ? (
          <img
            key={id}
            src={AUDIENCES[id].image}
            alt=""
            width={720}
            height={840}
            decoding="async"
            fetchPriority={id === audience ? 'high' : 'low'}
            data-active={id === audience}
            className="auth-aside-img"
          />
        ) : null;
      })}
      <div className="auth-aside-shade" aria-hidden="true" />
      <Logo className="h-6" />
      <div className="auth-aside-copy">
        <p className="auth-aside-kicker">{a.kicker}</p>
        <p className="auth-aside-headline" aria-live="polite">
          {a.headline}
        </p>
        {selectable && (
          <div className="auth-aside-dots">
            {TAB_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                aria-label={`Show ${AUDIENCES[id].label} view`}
                aria-pressed={id === audience}
                onClick={() => onSelect(id)}
                className="auth-aside-dot"
                data-on={id === audience}
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
