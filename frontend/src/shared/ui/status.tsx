import { Icon } from './icon';
import {
  CheckCircleIcon,
  CircleIcon,
  ClockIcon,
  InfoIcon,
  WarningCircleIcon,
  XCircleIcon,
} from './icons';
import { Badge, type Tone } from './layout';

/**
 * ONE vocabulary for status, used everywhere (docs/ui-polish/decisions.md):
 * green = in progress, active, healthy, passed, positive; red = paused, overdue, failed, at risk, negative;
 * amber = pending, needs action, due soon; blue = completed, published; grey = not started, closed, archived.
 * Colour always comes with the words and an icon, never alone.
 */
export type Meaning = 'positive' | 'negative' | 'pending' | 'info' | 'neutral';

export const MEANING_TONE: Record<Meaning, Tone> = {
  positive: 'success',
  negative: 'danger',
  pending: 'warning',
  info: 'info',
  neutral: 'neutral',
};

const MEANING_ICON: Record<Meaning, string> = {
  positive: CheckCircleIcon,
  negative: XCircleIcon,
  pending: ClockIcon,
  info: InfoIcon,
  neutral: CircleIcon,
};

/** the meaning of the status words the product uses (offerings, programs, submissions, gradebooks, colleges) */
export const STATUS_MEANING: Record<string, Meaning> = {
  active: 'positive',
  in_progress: 'positive',
  live: 'positive',
  passed: 'positive',
  verified: 'positive',
  healthy: 'positive',
  nominal: 'positive',
  approved: 'positive',
  released: 'positive',
  graded: 'positive',
  paused: 'negative',
  suspended: 'negative',
  overdue: 'negative',
  failed: 'negative',
  at_risk: 'negative',
  late: 'negative',
  rejected: 'negative',
  revoked: 'negative',
  dead: 'negative',
  pending: 'pending',
  invited: 'pending',
  submitted: 'pending',
  needs_grading: 'pending',
  due_soon: 'pending',
  watch: 'pending',
  returned: 'pending',
  completed: 'info',
  published: 'info',
  locked: 'info',
  not_started: 'neutral',
  draft: 'neutral',
  closed: 'neutral',
  archived: 'neutral',
  removed: 'neutral',
};

export function meaningOf(status: string): Meaning {
  return STATUS_MEANING[status] ?? 'neutral';
}

/** A status as a small pill: the words, an icon, the colour of its meaning. */
export function StatusPill({
  status,
  meaning,
  children,
}: {
  /** a status word of the product (see STATUS_MEANING) */
  status?: string;
  /** or say the meaning directly */
  meaning?: Meaning;
  children: string;
}) {
  const m = meaning ?? (status ? meaningOf(status) : 'neutral');
  return (
    <Badge tone={MEANING_TONE[m]}>
      <Icon
        icon={m === 'negative' ? WarningCircleIcon : MEANING_ICON[m]}
        size="sm"
        className="mr-1"
      />
      {children}
    </Badge>
  );
}
