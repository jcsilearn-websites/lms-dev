import { Link } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState } from 'react';
import { Avatar, avatarVariantOf } from '../../shared/ui/avatar';
import { Icon } from '../../shared/ui/icon';
import * as i from '../../shared/ui/icons';
import { cn } from '../../shared/utils/cn';
import { getThemePref, setThemePref, type ThemePref } from '../theme';

const THEMES: { pref: ThemePref; label: string; icon: string }[] = [
  { pref: 'system', label: 'System', icon: i.MonitorIcon },
  { pref: 'light', label: 'Light', icon: i.SunIcon },
  { pref: 'dark', label: 'Dark', icon: i.MoonIcon },
];

const item =
  'flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm font-medium hover:bg-muted';

/** The person's own corner at the top right: profile, settings, appearance and sign out. */
export function ProfileMenu({
  name,
  email,
  roleLabel,
  platform,
  photo,
  onSignOut,
}: {
  name: string;
  photo?: string | null | undefined;
  email: string;
  roleLabel: string;
  platform: boolean;
  /** only where the bar has no room for its own "Sign out" */
  onSignOut?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [pref, setPref] = useState<ThemePref>(getThemePref());
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const close = () => setOpen(false);
  const variant = avatarVariantOf(roleLabel);

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        className="on-navy flex min-h-11 items-center gap-2.5 py-1 hover:underline"
      >
        <span className="sr-only">Account: </span>
        <span className="hidden min-w-0 text-right sm:block">
          <span className="block max-w-[12rem] truncate text-sm font-medium leading-tight">
            {name}
          </span>
          <span className="block max-w-[11rem] truncate text-xs leading-tight text-on-navy-muted">
            {roleLabel}
          </span>
        </span>
        <Avatar name={name} src={photo} variant={variant} size={32} decorative />
        <Icon icon={i.CaretDownIcon} size="sm" className="hidden text-muted-foreground sm:block" />
      </button>
      {open && (
        <div
          id={id}
          className="absolute right-0 top-full z-50 mt-1.5 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border bg-surface p-1.5"
        >
          <div className="flex items-center gap-3 px-3 py-3">
            <Avatar name={name} src={photo} variant={variant} size={40} decorative />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{name}</p>
              <p className="truncate text-xs text-muted-foreground">{email}</p>
              <p className="truncate text-xs text-muted-foreground">{roleLabel}</p>
            </div>
          </div>
          <hr className="border-border" />
          <ul className="py-1">
            {!platform && (
              <li>
                <Link to={'/me' as '/'} onClick={close} className={item}>
                  <Icon icon={i.UserCircleIcon} size="sm" />
                  View profile
                </Link>
              </li>
            )}
            <li>
              <Link
                to={(platform ? '/me/security' : '/me') as '/'}
                onClick={close}
                className={item}
              >
                <Icon icon={i.GearSixIcon} size="sm" />
                Settings
              </Link>
            </li>
            {!platform && (
              <>
                <li>
                  <Link to={'/me/notifications' as '/'} onClick={close} className={item}>
                    <Icon icon={i.BellIcon} size="sm" />
                    My notification settings
                  </Link>
                </li>
                <li>
                  <Link to={'/me/data' as '/'} onClick={close} className={item}>
                    <Icon icon={i.DownloadSimpleIcon} size="sm" />
                    My data
                  </Link>
                </li>
              </>
            )}
          </ul>
          <hr className="border-border" />
          <fieldset className="px-2 py-2.5">
            <legend className="px-1 pb-1.5 text-xs font-semibold text-muted-foreground">
              Appearance
            </legend>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
              {THEMES.map((t) => (
                <button
                  key={t.pref}
                  type="button"
                  aria-pressed={pref === t.pref}
                  onClick={() => {
                    setThemePref(t.pref);
                    setPref(t.pref);
                  }}
                  className={cn(
                    'flex min-h-9 items-center justify-center gap-1.5 rounded-md text-xs font-semibold text-muted-foreground',
                    'aria-pressed:bg-surface aria-pressed:text-foreground ',
                  )}
                >
                  <Icon icon={t.icon} size="sm" />
                  {t.label}
                </button>
              ))}
            </div>
          </fieldset>
          {onSignOut && (
            <div className="border-t border-border pt-1">
              <button
                type="button"
                onClick={() => {
                  close();
                  onSignOut();
                }}
                className={item}
              >
                <Icon icon={i.SignOutIcon} size="sm" />
                Sign out
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
