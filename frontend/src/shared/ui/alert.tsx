import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './icon';
import { CheckCircleIcon, InfoIcon, WarningCircleIcon } from './icons';

const TONES = {
  danger: { box: 'border-danger/40 bg-danger/5', icon: 'text-danger', glyph: WarningCircleIcon },
  success: { box: 'border-success/40 bg-success/5', icon: 'text-success', glyph: CheckCircleIcon },
  info: { box: 'border-primary-line bg-primary-soft', icon: 'text-primary', glyph: InfoIcon },
};

/** A message in a box with an icon. Errors are announced (role="alert"), the rest is a polite status. */
export function Alert({
  tone = 'danger',
  children,
  className,
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('flex items-start gap-2.5 rounded-md border p-3 text-sm', t.box, className)}
    >
      <Icon icon={t.glyph} className={cn('mt-0.5', t.icon)} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
