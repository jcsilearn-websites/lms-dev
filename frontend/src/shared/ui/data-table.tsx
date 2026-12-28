import type { ReactNode } from 'react';
import { useMediaQuery } from '../utils/useMediaQuery';

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  /** The first column becomes the card title on a phone. */
  className?: string;
  /** dates, scores and other figures: the fixed-width face */
  mono?: boolean;
}

/**
 * Table on tablets and desktops, a list of cards on phones (below 768 px). Only the layout that is
 * shown is rendered (rendering both doubled the DOM and the work of every page with a list).
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  actions,
  highlight,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Names the table for screen readers. */
  caption: string;
  /** Per-row actions (shown as the last column / at the bottom of the card). */
  actions?: (row: T) => ReactNode;
  /** today, the selected row, your own rank: the amber wash (never the only sign) */
  highlight?: (row: T) => boolean;
}) {
  const wide = useMediaQuery('(min-width: 768px)');
  const [first, ...rest] = columns;
  if (wide) {
    return (
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-muted text-left">
            <tr>
              {columns.map((c) => (
                <th key={c.header} scope="col" className="caps px-3.5 py-3">
                  {c.header}
                </th>
              ))}
              {actions && (
                <th scope="col" className="caps px-3.5 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                className={`border-t border-rule-soft ${highlight?.(row) ? 'bg-amber-100' : ''}`}
              >
                {columns.map((c) => (
                  <td
                    key={c.header}
                    className={`px-3.5 py-3 align-middle ${c.mono ? 'font-mono text-[0.8125rem]' : ''} ${c.className ?? ''}`}
                  >
                    {c.cell(row)}
                  </td>
                ))}
                {actions && <td className="px-4 py-2 text-right">{actions(row)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <ul aria-label={caption} className="space-y-3">
      {rows.map((row) => (
        <li key={rowKey(row)} className={`card p-4 ${highlight?.(row) ? 'bg-amber-100' : ''}`}>
          {first && <div className="font-medium">{first.cell(row)}</div>}
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            {rest.map((c) => (
              <div key={c.header} className="contents">
                <dt className="text-muted-foreground">{c.header}</dt>
                <dd className="min-w-0 break-words">{c.cell(row)}</dd>
              </div>
            ))}
          </dl>
          {actions && <div className="mt-3 flex flex-wrap gap-2">{actions(row)}</div>}
        </li>
      ))}
    </ul>
  );
}
