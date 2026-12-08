import { type ReactNode, useEffect, useId, useRef } from 'react';
import { Button } from './button';

// Dialogs use the native <dialog> element opened with showModal(): the browser provides the focus
// trap, Escape to close, the backdrop, aria-modal and returning focus to the opener. No library.

export function Dialog({
  open,
  onClose,
  title,
  children,
  wide = false,
  blocking = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** for a long form with several fields in a row */
  wide?: boolean;
  /** Escape and the backdrop do not close it: only what is inside it does */
  blocking?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // one id per dialog: the step-up dialog opens over another one
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    // Escape closes the dialog natively; the click handler is only a mouse convenience (backdrop).
    // biome-ignore lint/a11y/useKeyWithClickEvents: <dialog> handles the keyboard itself
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (blocking) e.preventDefault();
      }}
      onClose={() => {
        // a browser may close a dialog on a second Escape whatever the page says: a blocking one comes straight back
        if (blocking && open) ref.current?.showModal();
        else onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !blocking) onClose(); // click on the backdrop
      }}
      className={`m-auto ${wide ? 'w-[min(46rem,calc(100vw-1rem))]' : 'w-[min(32rem,calc(100vw-2rem))]'} rounded-xl border border-t-4 border-border border-t-primary bg-surface p-0 text-foreground shadow-pop`}
    >
      {open && (
        <div className="rise-in space-y-4 p-5 sm:p-6">
          <h2 id={titleId} className="text-lg font-bold">
            {title}
          </h2>
          {children}
        </div>
      )}
    </dialog>
  );
}

/** Confirmation for a destructive action. The title and the confirm button NAME the target. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  pending = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  pending?: boolean;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="text-sm text-muted-foreground">{description}</div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm} loading={pending}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
