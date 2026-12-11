import { lazy, Suspense, useState } from 'react';

const StaffProfileDialog = lazy(() => import('./StaffProfileDialog'));

/** A person's name that opens their profile (loaded the first time it is clicked). Shown only to people who may read it. */
export function ProfileLink({
  userId,
  name,
  offeringId,
  label,
  className = 'font-medium text-primary underline',
}: {
  userId: string;
  name: string;
  offeringId?: string | undefined;
  /** the visible text when it is not the name (the name is then the dialog title and the accessible name) */
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        onMouseEnter={() => void import('./StaffProfileDialog')}
        onFocus={() => void import('./StaffProfileDialog')}
      >
        {label ?? name}
        {label && <span className="sr-only"> of {name}</span>}
      </button>
      {open && (
        <Suspense fallback={null}>
          <StaffProfileDialog
            userId={userId}
            offeringId={offeringId}
            name={name}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}
