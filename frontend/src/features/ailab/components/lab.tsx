import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Icon } from '../../../shared/ui/icon';
import {
  ArrowLeftIcon,
  ChartBarIcon,
  CheckCircleIcon,
  PlayCircleIcon,
  ShieldCheckIcon,
  SparkleIcon,
  WarningCircleIcon,
} from '../../../shared/ui/icons';
import { cn } from '../../../shared/utils/cn';

// The shared building blocks of the AI Skills Lab screens (docs/ui-review/ailab-polish/). Every lab page is made of these, so that a list,
// a challenge, a result and a figure look the same in all four domains. A domain's identity is ONE icon and its name, nothing else.

export const DOMAINS = {
  llm: { name: 'LLM Lab', short: 'LLM Lab', icon: SparkleIcon, to: '/ailab/llm' },
  genai: { name: 'Prompt Arena', short: 'Prompt Arena', icon: PlayCircleIcon, to: '/ailab/prompt' },
  data: {
    name: 'Power BI & Data Analytics',
    short: 'Data Analytics',
    icon: ChartBarIcon,
    to: '/ailab/data',
  },
  security: {
    name: 'Cyber Security & Ethical Hacking',
    short: 'Cyber Security',
    icon: ShieldCheckIcon,
    to: '/ailab/security',
  },
} as const;
export type DomainKey = keyof typeof DOMAINS;

const backClass =
  'inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground sm:min-h-8';

/** The head of a lab page: where it is (a link one level up), the title, one sentence, and the page's one action. */
export function LabHeader({
  title,
  description,
  domain,
  back,
  actions,
}: {
  title: string;
  description?: string | undefined;
  domain?: DomainKey;
  back?: { to: string; label: string };
  actions?: ReactNode;
}) {
  return (
    <header className="space-y-1 border-b border-border pb-4">
      {back && (
        <Link to={back.to as '/'} className={backClass}>
          <Icon icon={ArrowLeftIcon} size="sm" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {domain && (
            <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <Icon icon={DOMAINS[domain].icon} size="sm" />
              {DOMAINS[domain].name}
            </p>
          )}
          <h1 className="text-2xl font-bold sm:text-[1.75rem]">{title}</h1>
          {description && (
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/** Labelled facts in one line ("Test cases 3", "Best score 80 of 100"). A description list: a screen reader hears label and value together. */
export function Meta({
  items,
  className,
}: {
  items: readonly (readonly [label: string, value: ReactNode])[];
  className?: string;
}) {
  return (
    <dl className={cn('flex flex-wrap gap-x-5 gap-y-1 text-sm', className)}>
      {items.map(([label, value]) => (
        <div key={label} className="flex gap-1.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Right or not, said with an icon AND words. */
export function Verdict({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold',
        ok ? 'text-success' : 'text-danger',
      )}
    >
      <Icon icon={ok ? CheckCircleIcon : WarningCircleIcon} size="sm" />
      {children}
    </span>
  );
}

/** The result of each part of an attempt, as aligned rows. */
export function ResultList({
  label,
  rows,
}: {
  label: string;
  rows: readonly { id: string; name: string; ok: boolean }[];
}) {
  return (
    <ul
      aria-label={label}
      className="divide-y divide-border overflow-hidden rounded-md border border-border"
    >
      {rows.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <span className="min-w-0">{r.name}</span>
          <Verdict ok={r.ok}>{r.ok ? 'Correct' : 'Not correct'}</Verdict>
        </li>
      ))}
    </ul>
  );
}

/** A list of things to work on, as one panel of rows: name, one or two lines about it, its facts, and the way in. */
export function ItemList({ children }: { children: ReactNode }) {
  return <ul className="card divide-y divide-border">{children}</ul>;
}

export function ItemRow({
  title,
  tag,
  text,
  meta,
  action,
}: {
  title: string;
  tag?: string;
  text?: string;
  meta: readonly (readonly [string, ReactNode])[];
  action: { to: string; label: string; name: string };
}) {
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-5">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="text-base font-semibold">{title}</h2>
          {tag && <span className="text-xs font-semibold text-muted-foreground">{tag}</span>}
        </div>
        {text && <p className="line-clamp-2 max-w-2xl text-sm text-muted-foreground">{text}</p>}
        <Meta items={meta} />
      </div>
      <Link
        to={action.to as '/'}
        aria-label={action.name}
        className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border border-border px-4 text-sm font-semibold hover:bg-muted sm:min-w-24"
      >
        {action.label}
      </Link>
    </li>
  );
}

/** A challenge on a wide screen: what to do on the left (stays in view), where to do it on the right. One column on a phone. */
export function Split({ brief, children }: { brief: ReactNode; children: ReactNode }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="min-w-0 space-y-4 lg:sticky lg:top-20">{brief}</div>
      <div className="min-w-0 space-y-4">{children}</div>
    </div>
  );
}

/**
 * The button of a form with what it will cost, kept at the bottom of the window while the form is longer than it. Inside a card it runs to
 * the card's edges (`framed` = false); on its own it is a panel itself.
 */
export function ActionBar({ children, framed }: { children: ReactNode; framed?: boolean }) {
  return (
    <div
      className={cn(
        'sticky bottom-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 bg-surface py-3',
        framed ? 'card px-4 sm:px-6' : '-mx-4 border-t border-border px-4 sm:-mx-6 sm:px-6',
      )}
    >
      {children}
    </div>
  );
}

/** The tabs of a lab page: one tab stop, arrows move; the panel is `panel-<id>`, labelled by `tab-<id>`. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: readonly { readonly id: T; readonly label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="tabs">
      {tabs.map((t, n) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`tab-${t.id}`}
          aria-selected={value === t.id}
          aria-controls={`panel-${t.id}`}
          tabIndex={value === t.id ? 0 : -1}
          className="tab"
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            const next = tabs[(n + step + tabs.length) % tabs.length];
            if (!step || !next) return;
            onChange(next.id);
            document.getElementById(`tab-${next.id}`)?.focus();
          }}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** The key figures of a page in one row. */
export function KpiRow({
  items,
}: {
  items: readonly { label: string; value: string | number; note?: string }[];
}) {
  return (
    <dl
      className={cn(
        'card grid grid-cols-2 divide-border max-sm:gap-y-1 sm:divide-x',
        items.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-4',
      )}
    >
      {items.map((k) => (
        <div key={k.label} className="p-4">
          <dt className="text-sm text-muted-foreground">{k.label}</dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums">{k.value}</dd>
          {k.note && <dd className="text-xs text-muted-foreground">{k.note}</dd>}
        </div>
      ))}
    </dl>
  );
}
