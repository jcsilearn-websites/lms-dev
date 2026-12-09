import type { ProjectCheck } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useId, useRef, useState } from 'react';
import { Alert } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { ailabKeys, getStatus } from './ailab.api';
import { checkProject, dataKeys, getChecks, listChallenges, PROJECT_MAX_BYTES } from './data.api';
import { dataMessage } from './words';

const TABS = [
  { id: 'challenges', label: 'Challenges' },
  { id: 'project', label: 'Project check' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const GROUPS = { model: 'Model', measures: 'Measures', report: 'Report' } as const;

function Report({ check }: { check: ProjectCheck }) {
  const r = check.report;
  if (!r.readable)
    return (
      <Alert tone="danger">
        <p className="font-semibold">We could not read this project</p>
        <p className="mt-1">{r.reason}</p>
        <p className="mt-1">No score was given.</p>
      </Alert>
    );
  return (
    <div className="space-y-4">
      <p className="text-lg font-semibold" aria-live="polite">
        Score {check.score} out of 100
      </p>
      {r.summary && (
        <p className="text-sm text-muted-foreground">
          Found {r.summary.tables} tables, {r.summary.relationships} relationships,{' '}
          {r.summary.measures} measures, {r.summary.pages} pages and {r.summary.visuals} visuals.
        </p>
      )}
      {(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g) => (
        <section key={g} aria-label={GROUPS[g]}>
          <h3 className="font-semibold">{GROUPS[g]}</h3>
          <ul className="mt-2 space-y-2">
            {r.criteria
              .filter((c) => c.group === g)
              .map((c) => (
                <li key={c.id} className="rounded-md border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{c.label}</span>
                    <Badge tone={c.passed ? 'success' : 'danger'}>
                      {c.passed ? `Passed: ${c.points} points` : `Not yet: 0 of ${c.points} points`}
                    </Badge>
                  </div>
                  <p className="mt-1 text-muted-foreground">{c.found}</p>
                  {!c.passed && <p className="mt-1">How to fix: {c.fix}</p>}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ProjectCheckPanel() {
  const qc = useQueryClient();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [shown, setShown] = useState<ProjectCheck | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const history = useQuery({
    queryKey: dataKeys.checks,
    queryFn: ({ signal }) => getChecks(signal),
  });
  const send = useMutation({
    mutationFn: (file: File) => checkProject(file, setProgress),
    onMutate: () => {
      setProblem(null);
      setProgress(0);
    },
    onSuccess: (c) => {
      setShown(c);
      qc.setQueryData(dataKeys.checks, (old: { items: ProjectCheck[] } | undefined) => ({
        items: [c, ...(old?.items ?? [])].slice(0, 20),
      }));
    },
    onError: (e) => setProblem(dataMessage(e)),
    onSettled: () => setProgress(null),
  });
  const take = (file: File | undefined) => {
    if (!file) return;
    if (file.size > PROJECT_MAX_BYTES)
      return setProblem(
        'That file is larger than 5 MB. Zip only the project folder, without exported data or images.',
      );
    if (!/\.zip$/i.test(file.name))
      return setProblem('Choose a .zip file: zip the whole project folder.');
    send.mutate(file);
  };
  const busy = send.isPending;
  return (
    <div className="space-y-4">
      <Card title="Check your Power BI project">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>
            In Power BI Desktop, choose File, Save as, and pick the Power BI Project (.pbip) type.
          </li>
          <li>Zip the WHOLE project folder, not only the .pbip file.</li>
          <li>
            Upload the .zip here. The file is checked and then thrown away: only the result is kept.
          </li>
        </ol>
        <p className="mt-2 text-sm text-muted-foreground">
          The check reads your model, measures and report pages. It is a checklist, not a judge of
          good design. Up to 5 MB, 5 checks a minute.
        </p>
        <fieldset
          aria-label="Drop a project zip file here"
          className={`mt-4 rounded-md border-2 border-dashed p-6 text-center ${drag ? 'border-primary bg-muted' : 'border-border'}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            take(e.dataTransfer.files[0]);
          }}
        >
          <p className="text-sm">Drop your .zip here, or</p>
          <input
            ref={input}
            id={`${id}-file`}
            type="file"
            aria-label="Project .zip file"
            accept=".zip,application/zip"
            className="sr-only"
            onChange={(e) => {
              take(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <Button
            className="mt-2"
            loading={busy}
            onClick={() => input.current?.click()}
            aria-describedby={`${id}-help`}
          >
            Choose a .zip file
          </Button>
          <p id={`${id}-help`} className="sr-only">
            Zip file of a Power BI project folder, up to 5 megabytes
          </p>
          {progress !== null && (
            <p className="mt-2 text-sm tabular-nums" role="status">
              {progress < 1
                ? `Uploading ${Math.round(progress * 100)}%`
                : 'Checking your project...'}
            </p>
          )}
        </fieldset>
        {problem && (
          <Alert tone="danger" className="mt-3">
            {problem}
          </Alert>
        )}
      </Card>
      {shown && (
        <Card title="Result">
          <Report check={shown} />
        </Card>
      )}
      <Card title="Earlier checks">
        {history.isPending ? (
          <ListSkeleton rows={2} label="Loading earlier checks" />
        ) : history.isError ? (
          <ErrorState error={history.error} onRetry={() => void history.refetch()} />
        ) : history.data.items.length === 0 ? (
          <EmptyState title="No checks yet" description="Your results will be listed here." />
        ) : (
          <ul className="space-y-2 text-sm">
            {history.data.items.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{new Date(c.createdAt).toLocaleString()}</span>
                <span className="font-semibold">
                  {c.score === null ? 'Could not be read' : `Score ${c.score} out of 100`}
                </span>
                <Button variant="secondary" onClick={() => setShown(c)}>
                  Show this result
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Challenges() {
  const q = useQuery({ queryKey: dataKeys.list, queryFn: ({ signal }) => listChallenges(signal) });
  if (q.isPending) return <ListSkeleton rows={2} label="Loading the challenges" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.items.length === 0)
    return (
      <EmptyState
        title="No challenges yet"
        description="Your college has not published a data challenge yet."
      />
    );
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {q.data.items.map((c) => (
        <li key={c.id}>
          <Card className="h-full">
            <h2 className="text-lg font-semibold">{c.title}</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {c.bestScore === null ? 'Not tried yet' : `Best score ${c.bestScore} out of 100`} ·{' '}
              {c.attemptsLeft} of {c.attemptsCap} attempts left
            </p>
            <Link
              to={`/ailab/data/${c.id}` as '/'}
              className="mt-4 inline-flex min-h-11 items-center font-semibold text-primary underline"
            >
              Open {c.title}
            </Link>
          </Card>
        </li>
      ))}
    </ul>
  );
}

/** Power BI & Data Analytics: the challenges, and the project check. */
export function DataHomePage() {
  const [tab, setTab] = useState<Tab>('challenges');
  const status = useQuery({
    queryKey: ailabKeys.status,
    queryFn: ({ signal }) => getStatus(signal),
  });
  if (status.isPending) return <ListSkeleton rows={3} label="Loading Power BI & Data Analytics" />;
  if (status.isError)
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Power BI & Data Analytics"
        description="Practise on data made just for you, then have your Power BI project checked."
      />
      {!status.data.enabled ? (
        <Alert tone="info">
          AI Skills Lab is not switched on for your college yet. Ask an administrator.
        </Alert>
      ) : (
        <>
          <div role="tablist" aria-label="Power BI and data analytics" className="tabs">
            {TABS.map((t, n) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                className="tab"
                onClick={() => setTab(t.id)}
                onKeyDown={(e) => {
                  const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                  const next = TABS[(n + step + TABS.length) % TABS.length];
                  if (step && next) setTab(next.id);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === 'challenges' ? <Challenges /> : <ProjectCheckPanel />}
          </div>
        </>
      )}
    </div>
  );
}
