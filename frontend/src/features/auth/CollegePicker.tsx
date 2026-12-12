import type { CommonCollege } from '@lms/backend/contracts';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { describeError } from '../../shared/api/errors';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Icon } from '../../shared/ui/icon';
import { BuildingIcon } from '../../shared/ui/icons';
import { chooseCollege } from './common.api';

// the last college a person entered from this browser: a convenience for the preselection, never trusted (the server decides)
const LAST = 'lms:last-college';
const lastUsed = (): string | null => {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
};
const remember = (id: string) => {
  try {
    localStorage.setItem(LAST, id);
  } catch {
    // storage blocked: nothing to remember
  }
};

/**
 * After a full sign-in: no college (a friendly message), one (continue at once) or several (choose; the last used is preselected).
 * Choosing asks the server for a one-time handoff address on that college's own host, then goes there.
 */
export function CollegePicker({
  colleges,
  onRestart,
}: {
  colleges: CommonCollege[];
  onRestart: () => void;
}) {
  const [picked, setPicked] = useState<string>(() => {
    const last = lastUsed();
    return colleges.find((c) => c.id === last)?.id ?? colleges[0]?.id ?? '';
  });
  const [error, setError] = useState<string | null>(null);
  const [going, setGoing] = useState<CommonCollege | null>(null);
  const started = useRef(false);

  const go = async (college: CommonCollege) => {
    setError(null);
    setGoing(college);
    try {
      const { redirectUrl } = await chooseCollege(college.id);
      if (!/^https?:\/\//.test(redirectUrl)) throw new Error('unexpected address');
      remember(college.id);
      window.location.assign(redirectUrl);
    } catch (err) {
      setGoing(null);
      started.current = false;
      setError(
        err instanceof ApiError && err.code === 'handoff_invalid'
          ? 'This sign-in has ended. Sign in again.'
          : describeError(err),
      );
    }
  };

  const only = colleges.length === 1 ? colleges[0] : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, for the one college
  useEffect(() => {
    if (only && !started.current) {
      started.current = true;
      void go(only);
    }
  }, [only]);

  if (colleges.length === 0) {
    return (
      <div className="space-y-4 text-sm">
        <Alert tone="info">
          Your password is right, but you are not an active member of any college yet. Ask your
          college administrator for an invitation, or check that you used the email it was sent to.
        </Alert>
        <Button variant="secondary" className="w-full" onClick={onRestart}>
          Back to sign in
        </Button>
      </div>
    );
  }

  if (going || only) {
    const target = going ?? only;
    return (
      <div className="space-y-3 text-center" role="status">
        <p className="font-semibold">Taking you to {target?.displayName}…</p>
        {error && <Alert>{error}</Alert>}
        {error && (
          <Button className="w-full" onClick={onRestart}>
            Back to sign in
          </Button>
        )}
      </div>
    );
  }

  const chosen = colleges.find((c) => c.id === picked);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (chosen) void go(chosen);
      }}
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm text-muted-foreground">
          You belong to {colleges.length} colleges. Which one now?
        </legend>
        {colleges.map((c) => (
          <label
            key={c.id}
            className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 has-[:checked]:border-primary has-[:checked]:bg-muted has-[:focus-visible]:outline has-[:focus-visible]:outline-2"
          >
            <input
              type="radio"
              name="college"
              value={c.id}
              checked={picked === c.id}
              onChange={() => setPicked(c.id)}
              className="h-5 w-5 accent-[var(--primary)]"
            />
            <Icon icon={BuildingIcon} size="lg" className="text-primary" />
            <span className="min-w-0 flex-1 text-balance font-display font-semibold">
              {c.displayName}
            </span>
          </label>
        ))}
      </fieldset>
      {error && <Alert>{error}</Alert>}
      <Button type="submit" variant="accent" className="w-full" disabled={!chosen}>
        Continue
      </Button>
      <Button variant="secondary" className="w-full" onClick={onRestart}>
        Use a different account
      </Button>
    </form>
  );
}
