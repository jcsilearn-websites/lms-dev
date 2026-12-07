import type { MyBoards } from '@lms/backend/contracts';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { Card, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import {
  type BoardPeriod,
  boardPage,
  getPreference,
  learningKeys,
  myBoards,
  setPreference,
} from './learning.api';

type Board = MyBoards['boards'][number];
const keyOf = (b: Board) => `${b.kind}:${b.boardId}`;

/** Whether others see my name. */
function NameChoice() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: learningKeys.preference,
    queryFn: ({ signal }) => getPreference(signal),
  });
  // set during the click itself: the mutation reports 'pending' a tick later, and React would put the box back until then
  const [chosen, setChosen] = useState<boolean | null>(null);
  const save = useMutation({
    mutationFn: setPreference,
    onSuccess: (value) => {
      qc.setQueryData(learningKeys.preference, value);
      void qc.invalidateQueries({ queryKey: ['learning', 'board'] });
      toast.success(value.showName ? 'Your name is now shown.' : 'Your name is now hidden.');
    },
    onError: (err) => {
      setChosen(null);
      toast.error(describeError(err));
    },
  });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <Card>
      <label className="flex min-h-11 items-center gap-3 font-medium">
        <input
          type="checkbox"
          className="h-6 w-6"
          // flips at once; a refused change flips back
          checked={chosen ?? q.data?.showName ?? false}
          disabled={q.isPending || save.isPending}
          aria-describedby="name-effect"
          onChange={(e) => {
            setChosen(e.target.checked);
            save.mutate(e.target.checked);
          }}
        />
        Show my name on leaderboards
      </label>
      <p id="name-effect" className="text-sm text-muted-foreground">
        When on, other learners in your batch and program see your name next to your rank and XP;
        when off, they see an anonymous row.
      </p>
    </Card>
  );
}

function Ranking({ board, period }: { board: Board; period: BoardPeriod }) {
  const q = useInfiniteQuery({
    queryKey: learningKeys.board(board.kind, board.boardId, period),
    queryFn: ({ pageParam, signal }) =>
      boardPage(board.kind, board.boardId, period, pageParam, signal),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  if (q.isPending) return <ListSkeleton rows={6} label="Loading the leaderboard" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const first = q.data.pages[0];
  const rows = q.data.pages.flatMap((p) => p.items);
  return (
    <div className="space-y-3">
      <p className="text-sm" role="status">
        {first?.me
          ? `Your rank: ${first.me.rank}, with ${first.me.xp} XP`
          : 'You are not ranked on this board yet.'}
        {first?.asOf ? ` (as of ${new Date(first.asOf).toLocaleString('en-GB')})` : ''}
      </p>
      {rows.length === 0 ? (
        <EmptyState
          title="Nothing on this board yet"
          description="Ranks appear after learners earn XP; the board is updated every few minutes."
        />
      ) : (
        <table className="card w-full text-sm">
          <caption className="sr-only">{board.title}</caption>
          <thead>
            <tr className="border-b border-border text-left">
              <th scope="col" className="px-3 py-2">
                Rank
              </th>
              <th scope="col" className="px-3 py-2">
                Learner
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                XP
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.rank} className={r.isMe ? 'bg-primary-soft font-semibold' : undefined}>
                <td className="px-3 py-2 tabular-nums">{r.rank}</td>
                <td className="px-3 py-2">
                  {r.isMe
                    ? `${r.displayName ?? 'Anonymous learner'} (you)`
                    : (r.displayName ?? 'Anonymous learner')}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{r.xp}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {q.hasNextPage && (
        <Button
          variant="secondary"
          loading={q.isFetchingNextPage}
          onClick={() => void q.fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </div>
  );
}

/** Batch and program boards, this week and all time. */
export function LeaderboardsPage() {
  const [chosen, setChosen] = useState('');
  const [period, setPeriod] = useState<BoardPeriod>('week');
  const q = useQuery({ queryKey: learningKeys.boards, queryFn: ({ signal }) => myBoards(signal) });
  const boards = q.data?.boards ?? [];
  const board = boards.find((b) => keyOf(b) === chosen) ?? boards[0];
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Leaderboards" description="XP earned in your batch and your program." />
      {q.isPending ? (
        <ListSkeleton rows={4} label="Loading your leaderboards" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !board ? (
        <EmptyState
          title="No leaderboard yet"
          description="Leaderboards belong to training batches and programs you are enrolled in."
        />
      ) : (
        <>
          <NameChoice />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Select label="Board" value={keyOf(board)} onChange={(e) => setChosen(e.target.value)}>
              {boards.map((b) => (
                <option key={keyOf(b)} value={keyOf(b)}>
                  {b.title} ({b.kind === 'batch' ? 'batch' : 'whole program'})
                </option>
              ))}
            </Select>
            <fieldset className="flex gap-2">
              <legend className="sr-only">Period</legend>
              {(['week', 'all'] as const).map((p) => (
                <Button
                  key={p}
                  variant={period === p ? 'primary' : 'secondary'}
                  aria-pressed={period === p}
                  onClick={() => setPeriod(p)}
                >
                  {p === 'week' ? 'This week' : 'All time'}
                </Button>
              ))}
            </fieldset>
          </div>
          <Ranking board={board} period={period} />
        </>
      )}
    </div>
  );
}
