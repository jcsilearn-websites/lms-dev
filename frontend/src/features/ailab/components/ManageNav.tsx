import { Link } from '@tanstack/react-router';

const PAGES = [
  ['/ailab/manage', 'Settings and documents'],
  ['/ailab/manage/prompt', 'Prompt Arena challenges'],
  ['/ailab/manage/data', 'Data challenges'],
  ['/ailab/manage/security', 'Security challenges'],
  ['/ailab/manage/summary', 'Lab summary'],
] as const;

/** The staff pages of the lab, as one strip: where you are and where else you can go. */
export function ManageNav() {
  return (
    <nav aria-label="Manage the lab" className="tabs">
      {PAGES.map(([to, label]) => (
        <Link
          key={to}
          to={to as '/'}
          // the router marks the link of the page with aria-current; only that page, not the ones below it
          activeOptions={{ exact: true }}
          className="tab inline-flex items-center aria-[current=page]:border-b-primary aria-[current=page]:text-foreground"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
