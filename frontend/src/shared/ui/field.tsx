import type { InputHTMLAttributes, ReactNode } from 'react';
import { forwardRef, useId, useState } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './icon';
import { EyeIcon, EyeSlashIcon, WarningCircleIcon } from './icons';

export const INPUT_CLASS =
  'block min-h-11 w-full rounded-sm border border-input bg-surface px-3 text-base text-foreground placeholder:text-muted-foreground sm:min-h-10 sm:text-sm aria-[invalid=true]:border-danger';

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  /** extra element after the input (e.g. a "show password" toggle) */
  suffix?: ReactNode;
  /** a "Show" / "Hide" word beside the label instead of the eye inside the input */
  wordToggle?: boolean;
}

/**
 * A labelled input. The label is a real <label for>, the error is linked with aria-describedby and
 * announced (role="alert"), and the input is marked aria-invalid.
 */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, error, hint, suffix, wordToggle, className, id, name, ...rest },
  ref,
) {
  const auto = useId();
  const inputId = id ?? `${name ?? 'field'}-${auto}`;
  const errorId = `${name ?? inputId}-error`;
  const hintId = `${inputId}-hint`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ');
  // every password input can be read back. The toggle's name deliberately avoids the word "password": it must never be
  // mistaken for the field itself.
  const secret = rest.type === 'password';
  const [shown, setShown] = useState(false);
  return (
    <div className={cn('space-y-1', className)}>
      <div className="flex items-end justify-between gap-2">
        <label htmlFor={inputId} className="block text-sm font-semibold">
          {label}
        </label>
        {secret && wordToggle && (
          <button
            type="button"
            aria-pressed={shown}
            aria-controls={inputId}
            onClick={() => setShown((v) => !v)}
            className="min-h-11 min-w-11 text-right text-[0.8125rem] font-semibold text-link hover:underline"
          >
            {shown ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            ref={ref}
            id={inputId}
            name={name}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy || undefined}
            className={cn(INPUT_CLASS, secret && !wordToggle && 'pr-12')}
            {...rest}
            type={secret && shown ? 'text' : rest.type}
          />
          {secret && !wordToggle && (
            <button
              type="button"
              aria-label={shown ? 'Hide what you typed' : 'Show what you typed'}
              aria-pressed={shown}
              aria-controls={inputId}
              onClick={() => setShown((v) => !v)}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
            >
              <Icon icon={shown ? EyeSlashIcon : EyeIcon} />
            </button>
          )}
        </div>
        {suffix}
      </div>
      {hint && !error && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="flex items-start gap-1.5 text-sm text-danger">
          <Icon icon={WarningCircleIcon} size="sm" className="mt-0.5" />
          {error}
        </p>
      )}
    </div>
  );
});
