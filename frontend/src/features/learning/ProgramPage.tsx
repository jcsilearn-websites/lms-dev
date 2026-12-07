import type { MyProgramDetail, MyProgramItem } from '@lms/backend/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { Icon } from '../../shared/ui/icon';
import { LockSimpleIcon } from '../../shared/ui/icons';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ItemStatusBadge, ProgressBar } from '../progress/ProgressBar';
import { learningKeys, myProgram, myRecommendations, mySkills } from './learning.api';
import { exactPercent, lockWords, share } from './words';

const itemLink = 'inline-flex min-h-11 items-center font-medium text-primary hover:underline';

function ItemLink({
  offeringId,
  itemId,
  title,
}: Record<'offeringId' | 'itemId' | 'title', string>) {
  return (
    <Link
      to={'/offerings/$id/items/$itemId' as '/'}
      params={{ id: offeringId, itemId } as never}
      className={itemLink}
    >
      {title}
    </Link>
  );
}

function ItemRow({ offeringId, item }: { offeringId: string; item: MyProgramItem }) {
  return (
    <li className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <div className="min-w-0">
        {item.lock ? (
          <>
            <span className="flex min-h-9 items-center gap-2 font-medium">
              <Icon icon={LockSimpleIcon} size="sm" className="text-muted-foreground" />
              {item.title}
            </span>
            <p className="text-sm text-muted-foreground">Locked: {lockWords(item.lock)}</p>
          </>
        ) : (
          <ItemLink offeringId={offeringId} itemId={item.itemId} title={item.title} />
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {!item.required && <Badge>Optional</Badge>}
        {item.lock ? <Badge>Locked</Badge> : <ItemStatusBadge status={item.status} />}
      </div>
    </li>
  );
}

/** Skill scores as bars, with the strongest and the weakest named. */
function Skills({ programId }: { programId: string }) {
  const q = useQuery({
    queryKey: learningKeys.skills(programId),
    queryFn: ({ signal }) => mySkills(programId, signal),
  });
  if (q.isPending) return <ListSkeleton rows={3} label="Loading your skills" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const scored = q.data.skills.map((s) => ({ ...s, value: exactPercent(s.num, s.den) }));
  if (scored.length === 0)
    return <p className="text-sm text-muted-foreground">This program does not measure skills.</p>;
  const withValue = scored.filter((s) => s.value !== null) as ((typeof scored)[number] & {
    value: number;
  })[];
  const ranked = [...withValue].sort((a, b) => b.value - a.value);
  const best = ranked[0];
  const worst = ranked.at(-1);
  return (
    <div className="space-y-4">
      {best && worst && best.value !== worst.value && (
        <p className="text-sm">
          Strongest: <strong>{best.name}</strong>. Weakest: <strong>{worst.name}</strong>.
        </p>
      )}
      <ul aria-label="Skill scores" className="space-y-3">
        {scored.map((s) => (
          <li key={s.skillId}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">{s.name}</span>
              <span className="tabular-nums text-muted-foreground">
                {s.value === null ? 'No result yet' : `${s.value}%${s.level ? `, ${s.level}` : ''}`}
              </span>
            </div>
            {s.value !== null && (
              <div
                role="progressbar"
                aria-label={`${s.name} score`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={s.value}
                className="mt-1 h-2 w-full overflow-hidden rounded-full bg-muted"
              >
                <div className="h-full rounded-full bg-primary" style={{ width: `${s.value}%` }} />
              </div>
            )}
            {s.belowMinimum && (
              <p className="mt-1 text-xs text-warning">
                Below the program's minimum of {s.minPercent}%
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Placement({ placement }: { placement: NonNullable<MyProgramDetail['placement']> }) {
  return (
    <Card title="Placement test">
      <p className="font-medium">{placement.title}</p>
      <p className="mb-1 text-sm text-muted-foreground">
        {placement.taken
          ? 'You have taken it. Your skill gaps come from it and from your later work.'
          : 'Take it to see which skills to work on first.'}
      </p>
      <ItemLink
        offeringId={placement.offeringId}
        itemId={placement.itemId}
        title={placement.taken ? 'Open the placement test' : 'Start the placement test'}
      />
    </Card>
  );
}

/** What the placement test and later work say to practise. */
function Recommendations({ programId }: { programId: string }) {
  const q = useQuery({
    queryKey: learningKeys.recommendations(programId),
    queryFn: ({ signal }) => myRecommendations(programId, signal),
    // the server may answer from a copy up to 30 seconds old: asking again sooner shows nothing new
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  return (
    <div className="space-y-4">
      {q.isPending ? (
        <ListSkeleton rows={3} label="Loading suggestions" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          {q.data.gaps.some((g) => g.weak) && (
            <ul aria-label="Skill gaps" className="space-y-1 text-sm">
              {q.data.gaps
                .filter((g) => g.weak)
                .map((g) => (
                  <li key={g.skillId}>
                    <strong>{g.name}</strong>:{' '}
                    {g.percent === null
                      ? 'no result yet'
                      : `${Math.round(g.percent)}% of the ${Math.round(g.target)}% target`}
                  </li>
                ))}
            </ul>
          )}
          {q.data.items.length === 0 && q.data.programs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing to suggest right now. Suggestions appear when a skill is below its target.
            </p>
          ) : (
            <ul aria-label="Suggestions" className="grid gap-3 sm:grid-cols-2">
              {q.data.items.map((i) => (
                <li key={i.itemId} className="rounded-md border border-border p-3">
                  {i.locked ? (
                    <p className="font-medium">{i.title} (locked)</p>
                  ) : (
                    <ItemLink offeringId={i.offeringId} itemId={i.itemId} title={i.title} />
                  )}
                  <p className="text-sm text-muted-foreground">{i.reason}</p>
                </li>
              ))}
              {q.data.programs.map((p) => (
                <li key={p.programId} className="rounded-md border border-border p-3">
                  <p className="font-medium">{p.title}</p>
                  <p className="text-sm text-muted-foreground">{p.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** One program: progress, what to practise, skills, and every item with what holds it closed. */
export function ProgramPage() {
  // the third part of /learn/programs/<id>
  const programId = useRouterState({ select: (s) => s.location.pathname.split('/')[3] ?? '' });
  const q = useQuery({
    queryKey: learningKeys.program(programId),
    queryFn: ({ signal }) => myProgram(programId, signal),
  });
  if (q.isPending) return <ListSkeleton rows={6} label="Loading the program" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <PageHeader title={p.title} description={p.description || undefined} />
        <ProgressBar
          percent={share(p.done, p.total)}
          label={`Progress in ${p.title}`}
          detail={`${p.done} of ${p.total} required items`}
        />
      </div>
      {p.placement && <Placement placement={p.placement} />}
      {p.stages.length === 0 && (
        <EmptyState title="No stages yet" description="Your college has not added any content." />
      )}
      {p.stages.map((stage) => (
        <Card key={stage.stageId} title={stage.title}>
          {stage.courses.length === 0 && (
            <p className="text-sm text-muted-foreground">No course is open in this stage yet.</p>
          )}
          {stage.courses.map((course) => (
            <section key={course.offeringId} className="mt-3 first:mt-0">
              <h3 className="font-semibold">{course.title}</h3>
              <ul aria-label={`Items of ${course.title}`} className="divide-y divide-border">
                {course.items.map((item) => (
                  <ItemRow key={item.itemId} offeringId={course.offeringId} item={item} />
                ))}
              </ul>
            </section>
          ))}
        </Card>
      ))}
      <Card title="What to work on">
        <Recommendations programId={programId} />
      </Card>
      <Card title="Skills">
        <Skills programId={programId} />
      </Card>
    </div>
  );
}
