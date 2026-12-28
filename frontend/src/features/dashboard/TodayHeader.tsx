import { PageHeader } from '../../shared/ui/layout';

/** A college day (YYYY-MM-DD) in words. It is already the college's day, so no time zone may move it. */
export const dayWords = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );

/**
 * The head of the Today page. It is drawn before anything has been asked for (the title is the date once the college's day is
 * known), so the page has its words at the first paint and nothing above the figures moves afterwards.
 */
export function TodayHeader({ today, place }: { today?: string | undefined; place?: string }) {
  return (
    <PageHeader
      label="Today"
      title={
        today
          ? dayWords(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
          : 'Today'
      }
      description="What is due, how far you have come and what to do next, all in one place."
      actions={
        place ? <p className="text-sm font-medium text-muted-foreground">{place}</p> : undefined
      }
    />
  );
}
