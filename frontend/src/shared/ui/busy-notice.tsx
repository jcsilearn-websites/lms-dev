import { Icon } from './icon';
import { HourglassIcon } from './icons';

/** Shown while a sign-in is being retried by itself. */
export function BusyNotice() {
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm"
    >
      <Icon icon={HourglassIcon} className="mt-0.5 text-warning" />
      <span>Many people are signing in, please wait. We are trying again for you.</span>
    </p>
  );
}
