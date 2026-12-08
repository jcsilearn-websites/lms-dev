import { useMutation, useQueryClient } from '@tanstack/react-query';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { toast } from '../../shared/ui/toast';

/** One write: it says what happened, and the screens that show the thing ask for it again. */
export function useWrite<V>(
  run: (v: V) => Promise<unknown>,
  done: string,
  stale: readonly (readonly unknown[])[],
  after?: () => void,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: async () => {
      toast.success(done);
      after?.();
      await Promise.all(stale.map((queryKey) => qc.invalidateQueries({ queryKey })));
    },
    onError: (err) => toast.error(describeError(err)),
  });
}

export function LoadMore({
  list,
}: {
  list: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
}) {
  if (!list.hasNextPage) return null;
  return (
    <div className="flex justify-center">
      <Button
        variant="secondary"
        loading={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
      >
        Load more
      </Button>
    </div>
  );
}

/** The value of a named field of a submitted form, trimmed. */
export const field = (form: HTMLFormElement, name: string): string =>
  String(new FormData(form).get(name) ?? '').trim();

export function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm sm:min-h-9">
      <input
        type="checkbox"
        className="h-5 w-5 shrink-0"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0 break-words">{label}</span>
    </label>
  );
}
